import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { colors } from "../src/theme";
import { archiveInstitutionSchoolPost, createInstitutionSchoolPost, getInstitutionSchoolPosts, listInstitutionMemberships, type InstitutionSchoolPost } from "../src/api";

export default function NoticesScreen() {
  const [institutionId, setInstitutionId] = useState("");
  const [posts, setPosts] = useState<InstitutionSchoolPost[]>([]);
  const [canManage, setCanManage] = useState(false);
  const [busy, setBusy] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState({ title: "", body: "", audience: "all" as "all" | "students" | "staff" });

  const load = useCallback(async (quiet = false) => {
    quiet ? setRefreshing(true) : setBusy(true);
    setError("");
    try {
      const memberships = await listInstitutionMemberships();
      const active = (memberships.memberships || []).find(item => item.status === "active" && ["institution_admin", "student", "reviewer", "read_only"].includes(item.role));
      if (!active) throw new Error("An active school membership is required to view notices.");
      setInstitutionId(active.institutionId);
      const result = await getInstitutionSchoolPosts(active.institutionId, "notice");
      setPosts(result.posts); setCanManage(result.canManage); setLoaded(true);
    } catch (e: any) { setError(e?.message || "School notices could not be loaded."); }
    finally { setBusy(false); setRefreshing(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const publish = async () => {
    if (!institutionId) return;
    if (draft.title.trim().length < 3 || draft.body.trim().length < 5) {
      setError("Enter a notice title and message (at least 5 characters)."); return;
    }
    setSaving(true); setError("");
    try {
      await createInstitutionSchoolPost(institutionId, { type: "notice", title: draft.title.trim(), body: draft.body.trim(), audience: draft.audience });
      setDraft({ title: "", body: "", audience: "all" });
      await load(true);
    } catch (e: any) { setError(e?.message || "Notice could not be published."); }
    finally { setSaving(false); }
  };

  const archive = (post: InstitutionSchoolPost) => Alert.alert("Archive notice?", post.title + " will be removed from the active school notice feed.", [
    { text: "Cancel", style: "cancel" },
    { text: "Archive", style: "destructive", onPress: async () => {
      setSaving(true); setError("");
      try { await archiveInstitutionSchoolPost(institutionId, post.id); setPosts(current => current.filter(item => item.id !== post.id)); }
      catch (e: any) { setError(e?.message || "Notice could not be archived."); }
      finally { setSaving(false); }
    } },
  ]);

  return <SafeAreaView style={styles.safe}>
    <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} tintColor={colors.accent}/>}>
      <Pressable onPress={() => router.back()} style={styles.back}><Ionicons name="arrow-back" size={20} color={colors.text}/><Text style={styles.backText}>School workspace</Text></Pressable>
      <Text style={styles.eyebrow}>SECUREID · SCHOOL COMMUNICATION</Text><Text style={styles.title}>Notices & circulars</Text>
      <Text style={styles.subtitle}>Share school announcements, circulars, event updates and important instructions with the intended audience.</Text>
      {busy ? <View style={styles.loading}><ActivityIndicator color={colors.accent}/><Text style={styles.muted}>Loading school notices…</Text></View> : null}
      {!busy && error ? <View style={styles.notice}><Text style={styles.error}>{error}</Text><Pressable onPress={() => load()}><Text style={styles.retry}>Refresh data</Text></Pressable></View> : null}
      {!busy && loaded && canManage ? <View style={styles.form}>
        <Text style={styles.formTitle}>Publish a circular</Text>
        <Text style={styles.label}>Notice title</Text><TextInput accessibilityLabel="Notice title" value={draft.title} onChangeText={value => setDraft(current => ({ ...current, title: value }))} placeholder="e.g. Parent-teacher meeting" placeholderTextColor={colors.muted} style={styles.input} editable={!saving}/>
        <Text style={styles.label}>Message / circular details</Text><TextInput accessibilityLabel="Notice message" multiline value={draft.body} onChangeText={value => setDraft(current => ({ ...current, body: value }))} placeholder="Write the announcement and important instructions…" placeholderTextColor={colors.muted} style={[styles.input, styles.multiline]} editable={!saving}/>
        <Text style={styles.label}>Audience</Text><View style={styles.audience}>{(["all","students","staff"] as const).map(value => <Pressable key={value} onPress={() => setDraft(current => ({ ...current, audience: value }))} style={[styles.chip, draft.audience === value && styles.chipActive]}><Text style={[styles.chipText, draft.audience === value && styles.chipTextActive]}>{value === "all" ? "Everyone" : value === "staff" ? "Teachers & staff" : "Students"}</Text></Pressable>)}</View>
        <Pressable accessibilityRole="button" disabled={saving} onPress={publish} style={[styles.submit, saving && styles.disabled]}><Text style={styles.submitText}>{saving ? "Publishing…" : "Publish notice"}</Text></Pressable>
      </View> : null}
      {!busy && loaded && !canManage ? <View style={styles.notice}><Text style={styles.muted}>Official announcements published by your school appear below.</Text></View> : null}
      {!busy && loaded ? <>
        <Text style={styles.sectionTitle}>Published notices · {posts.length}</Text>
        {posts.length ? posts.map(post => <View key={post.id} style={styles.post}>
          <View style={styles.postTop}><View style={styles.postIcon}><Ionicons name="megaphone-outline" size={19} color={colors.accent}/></View><View style={{flex:1}}><Text style={styles.postTitle}>{post.title}</Text><Text style={styles.meta}>{post.audience === "all" ? "Everyone" : post.audience === "staff" ? "Teachers & staff" : "Students"} · {new Date(post.createdAt).toLocaleString()}</Text></View></View>
          <Text style={styles.body}>{post.body}</Text>
          {canManage ? <Pressable accessibilityRole="button" disabled={saving} onPress={() => archive(post)} style={styles.archive}><Ionicons name="archive-outline" size={15} color={colors.warning}/><Text style={styles.archiveText}>Archive notice</Text></Pressable> : null}
        </View>) : <View style={styles.empty}><Ionicons name="megaphone-outline" size={28} color={colors.muted}/><Text style={styles.muted}>No notices have been published yet.</Text></View>}
      </> : null}
    </ScrollView>
  </SafeAreaView>;
}
const styles = StyleSheet.create({
 safe:{flex:1,backgroundColor:colors.background},content:{padding:18,paddingBottom:42},back:{flexDirection:"row",alignItems:"center",gap:8,paddingVertical:8,marginBottom:18},backText:{color:colors.text,fontSize:13,fontWeight:"700"},
 eyebrow:{color:colors.accent,fontSize:10,fontWeight:"800",letterSpacing:1.4},title:{color:colors.text,fontSize:27,fontWeight:"900",marginTop:7},subtitle:{color:colors.muted,fontSize:13,lineHeight:19,marginTop:6,marginBottom:18},
 loading:{padding:28,alignItems:"center",gap:10},muted:{color:colors.muted,fontSize:11,lineHeight:17},form:{padding:14,borderRadius:16,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border,marginBottom:15},formTitle:{color:colors.text,fontSize:15,fontWeight:"900",marginBottom:8},label:{color:colors.muted,fontSize:10,fontWeight:"800",marginTop:9,marginBottom:4},input:{paddingHorizontal:12,paddingVertical:11,borderRadius:10,borderWidth:1,borderColor:colors.border,backgroundColor:colors.background,color:colors.text,fontSize:12},multiline:{minHeight:125,textAlignVertical:"top"},audience:{flexDirection:"row",flexWrap:"wrap",gap:7},chip:{paddingHorizontal:11,paddingVertical:9,borderRadius:9,borderWidth:1,borderColor:colors.border},chipActive:{backgroundColor:"#153444",borderColor:colors.accent},chipText:{color:colors.muted,fontSize:10,fontWeight:"700"},chipTextActive:{color:colors.accent},submit:{alignItems:"center",padding:13,borderRadius:11,backgroundColor:colors.accent,marginTop:14},submitText:{color:"#07111f",fontSize:11,fontWeight:"900"},disabled:{opacity:.45},sectionTitle:{color:colors.text,fontSize:17,fontWeight:"900",marginTop:8,marginBottom:10},post:{padding:14,borderRadius:15,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border,marginBottom:11},postTop:{flexDirection:"row",alignItems:"center",gap:10},postIcon:{width:38,height:38,borderRadius:12,backgroundColor:"#153444",alignItems:"center",justifyContent:"center"},postTitle:{color:colors.text,fontSize:14,fontWeight:"900"},meta:{color:colors.muted,fontSize:10,marginTop:5},body:{color:colors.text,fontSize:12,lineHeight:19,marginTop:13},archive:{flexDirection:"row",alignItems:"center",gap:6,alignSelf:"flex-start",paddingHorizontal:11,paddingVertical:8,borderRadius:9,borderWidth:1,borderColor:colors.border,marginTop:13},archiveText:{color:colors.warning,fontSize:10,fontWeight:"800"},empty:{alignItems:"center",padding:25,gap:9,backgroundColor:colors.surface,borderRadius:14,borderWidth:1,borderColor:colors.border},notice:{padding:15,borderRadius:14,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border},error:{color:"#ffaaaa",fontSize:12},retry:{color:colors.accent,fontWeight:"800",marginTop:9}
});
