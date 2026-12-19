import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { colors } from "../src/theme";
import { archiveInstitutionSchoolPost, createInstitutionSchoolPost, getInstitutionSchoolPosts, listInstitutionMemberships, type InstitutionSchoolPost } from "../src/api";

export default function HomeworkScreen() {
  const [institutionId, setInstitutionId] = useState("");
  const [posts, setPosts] = useState<InstitutionSchoolPost[]>([]);
  const [canManage, setCanManage] = useState(false);
  const [busy, setBusy] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState({ title: "", subject: "", classLabel: "", body: "", dueDate: "", dueTime: "17:00", audience: "students" as "all" | "students" | "staff" });

  const load = useCallback(async (quiet = false) => {
    quiet ? setRefreshing(true) : setBusy(true);
    setError("");
    try {
      const memberships = await listInstitutionMemberships();
      const active = (memberships.memberships || []).find(item => item.status === "active" && ["institution_admin", "student", "reviewer", "read_only"].includes(item.role));
      if (!active) throw new Error("An active school membership is required to view homework.");
      setInstitutionId(active.institutionId);
      const result = await getInstitutionSchoolPosts(active.institutionId, "homework");
      setPosts(result.posts); setCanManage(result.canManage); setLoaded(true);
    } catch (e: any) { setError(e?.message || "Homework could not be loaded."); }
    finally { setBusy(false); setRefreshing(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const publish = async () => {
    if (!institutionId) return;
    if (draft.title.trim().length < 3 || draft.body.trim().length < 5 || !draft.dueDate.match(/^\d{4}-\d{2}-\d{2}$/) || !draft.dueTime.match(/^([01]\d|2[0-3]):[0-5]\d$/)) {
      setError("Enter a title, instructions, valid due date (YYYY-MM-DD) and due time."); return;
    }
    const due = new Date(draft.dueDate + "T" + draft.dueTime + ":00");
    if (!Number.isFinite(due.getTime()) || due.getTime() <= Date.now()) {
      setError("Homework due date and time must be in the future."); return;
    }
    setSaving(true); setError("");
    try {
      await createInstitutionSchoolPost(institutionId, { type: "homework", title: draft.title.trim(), subject: draft.subject.trim(), classLabel: draft.classLabel.trim(), body: draft.body.trim(), dueAt: due.toISOString(), audience: draft.audience });
      setDraft({ title: "", subject: "", classLabel: "", body: "", dueDate: "", dueTime: "17:00", audience: "students" });
      await load(true);
    } catch (e: any) { setError(e?.message || "Homework could not be published."); }
    finally { setSaving(false); }
  };

  const archive = (post: InstitutionSchoolPost) => {
    Alert.alert("Archive homework?", post.title + " will be removed from the active student feed.", [
      { text: "Cancel", style: "cancel" },
      { text: "Archive", style: "destructive", onPress: async () => {
        setSaving(true); setError("");
        try { await archiveInstitutionSchoolPost(institutionId, post.id); setPosts(current => current.filter(item => item.id !== post.id)); }
        catch (e: any) { setError(e?.message || "Homework could not be archived."); }
        finally { setSaving(false); }
      } },
    ]);
  };

  return <SafeAreaView style={styles.safe}>
    <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} tintColor={colors.accent}/>}>
      <Pressable onPress={() => router.back()} style={styles.back}><Ionicons name="arrow-back" size={20} color={colors.text}/><Text style={styles.backText}>School workspace</Text></Pressable>
      <Text style={styles.eyebrow}>SECUREID · ACADEMICS</Text><Text style={styles.title}>Homework & assignments</Text>
      <Text style={styles.subtitle}>Publish subject-wise instructions for the right class or student audience, with a clear due date.</Text>
      {busy ? <View style={styles.loading}><ActivityIndicator color={colors.accent}/><Text style={styles.muted}>Loading school homework…</Text></View> : null}
      {!busy && error ? <View style={styles.notice}><Text style={styles.error}>{error}</Text><Pressable onPress={() => load()}><Text style={styles.retry}>Refresh data</Text></Pressable></View> : null}
      {!busy && loaded && canManage ? <View style={styles.form}>
        <Text style={styles.formTitle}>Publish homework</Text>
        <Text style={styles.label}>Assignment title</Text><TextInput accessibilityLabel="Homework title" value={draft.title} onChangeText={value => setDraft(current => ({ ...current, title: value }))} placeholder="e.g. Mathematics worksheet" placeholderTextColor={colors.muted} style={styles.input} editable={!saving}/>
        <View style={styles.row}><View style={styles.half}><Text style={styles.label}>Subject</Text><TextInput accessibilityLabel="Homework subject" value={draft.subject} onChangeText={value => setDraft(current => ({ ...current, subject: value }))} placeholder="Mathematics" placeholderTextColor={colors.muted} style={styles.input} editable={!saving}/></View><View style={styles.half}><Text style={styles.label}>Class / section</Text><TextInput accessibilityLabel="Homework class or section" value={draft.classLabel} onChangeText={value => setDraft(current => ({ ...current, classLabel: value }))} placeholder="Class 3-A" placeholderTextColor={colors.muted} style={styles.input} editable={!saving}/></View></View>
        <Text style={styles.label}>Instructions</Text><TextInput accessibilityLabel="Homework instructions" multiline value={draft.body} onChangeText={value => setDraft(current => ({ ...current, body: value }))} placeholder="Write the assignment and instructions…" placeholderTextColor={colors.muted} style={[styles.input, styles.multiline]} editable={!saving}/>
        <Text style={styles.label}>Due date (YYYY-MM-DD)</Text><TextInput accessibilityLabel="Homework due date" value={draft.dueDate} onChangeText={value => setDraft(current => ({ ...current, dueDate: value }))} placeholder="2027-03-15" placeholderTextColor={colors.muted} style={styles.input} editable={!saving}/>
        <View style={styles.row}><View style={styles.half}><Text style={styles.label}>Due time</Text><TextInput accessibilityLabel="Homework due time" value={draft.dueTime} onChangeText={value => setDraft(current => ({ ...current, dueTime: value }))} placeholder="17:00" placeholderTextColor={colors.muted} style={styles.input} editable={!saving}/></View><View style={styles.half}><Text style={styles.label}>Audience</Text><View style={styles.audience}>{(["students","staff","all"] as const).map(value => <Pressable key={value} onPress={() => setDraft(current => ({ ...current, audience: value }))} style={[styles.audienceChip, draft.audience === value && styles.audienceActive]}><Text style={[styles.audienceText, draft.audience === value && styles.audienceTextActive]}>{value === "all" ? "Everyone" : value === "staff" ? "Staff" : "Students"}</Text></Pressable>)}</View></View></View>
        <Pressable accessibilityRole="button" disabled={saving} onPress={publish} style={[styles.submit, saving && styles.disabled]}><Text style={styles.submitText}>{saving ? "Publishing…" : "Publish homework"}</Text></Pressable>
      </View> : null}
      {!busy && loaded && !canManage ? <View style={styles.notice}><Text style={styles.muted}>Homework published by the school will appear here.</Text></View> : null}
      {!busy && loaded ? <>
        <Text style={styles.sectionTitle}>Active homework · {posts.length}</Text>
        {posts.length ? posts.map(post => <View key={post.id} style={styles.post}>
          <View style={styles.postTop}><Text style={styles.postTitle}>{post.title}</Text>{post.subject ? <Text style={styles.subject}>{post.subject}</Text> : null}</View>
          <Text style={styles.meta}>{post.classLabel || "All classes"} · {post.audience === "all" ? "Everyone" : post.audience === "staff" ? "Teachers & staff" : "Students"}</Text>
          <Text style={styles.body}>{post.body}</Text>
          <View style={styles.due}><Ionicons name="time-outline" size={15} color={colors.accent}/><Text style={styles.dueText}>Due {post.dueAt ? new Date(post.dueAt).toLocaleString() : "Not specified"}</Text></View>
          {canManage ? <Pressable accessibilityRole="button" disabled={saving} onPress={() => archive(post)} style={styles.archive}><Ionicons name="archive-outline" size={15} color={colors.warning}/><Text style={styles.archiveText}>Archive</Text></Pressable> : null}
        </View>) : <View style={styles.empty}><Ionicons name="book-outline" size={28} color={colors.muted}/><Text style={styles.muted}>No active homework has been published yet.</Text></View>}
      </> : null}
    </ScrollView>
  </SafeAreaView>;
}
const styles = StyleSheet.create({
 safe:{flex:1,backgroundColor:colors.background},content:{padding:18,paddingBottom:42},back:{flexDirection:"row",alignItems:"center",gap:8,paddingVertical:8,marginBottom:18},backText:{color:colors.text,fontSize:13,fontWeight:"700"},
 eyebrow:{color:colors.accent,fontSize:10,fontWeight:"800",letterSpacing:1.4},title:{color:colors.text,fontSize:27,fontWeight:"900",marginTop:7},subtitle:{color:colors.muted,fontSize:13,lineHeight:19,marginTop:6,marginBottom:18},
 loading:{padding:28,alignItems:"center",gap:10},muted:{color:colors.muted,fontSize:11,lineHeight:17},form:{padding:14,borderRadius:16,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border,marginBottom:15},formTitle:{color:colors.text,fontSize:15,fontWeight:"900",marginBottom:8},label:{color:colors.muted,fontSize:10,fontWeight:"800",marginTop:9,marginBottom:4},input:{paddingHorizontal:12,paddingVertical:11,borderRadius:10,borderWidth:1,borderColor:colors.border,backgroundColor:colors.background,color:colors.text,fontSize:12},multiline:{minHeight:105,textAlignVertical:"top"},row:{flexDirection:"row",gap:9},half:{flex:1},audience:{flexDirection:"row",flexWrap:"wrap",gap:5},audienceChip:{paddingHorizontal:7,paddingVertical:9,borderRadius:8,borderWidth:1,borderColor:colors.border},audienceActive:{backgroundColor:"#153444",borderColor:colors.accent},audienceText:{color:colors.muted,fontSize:9,fontWeight:"700"},audienceTextActive:{color:colors.accent},submit:{alignItems:"center",padding:13,borderRadius:11,backgroundColor:colors.accent,marginTop:13},submitText:{color:"#07111f",fontSize:11,fontWeight:"900"},disabled:{opacity:.45},sectionTitle:{color:colors.text,fontSize:17,fontWeight:"900",marginTop:8,marginBottom:10},post:{padding:14,borderRadius:15,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border,marginBottom:11},postTop:{flexDirection:"row",justifyContent:"space-between",alignItems:"flex-start",gap:8},postTitle:{color:colors.text,fontSize:14,fontWeight:"900",flex:1},subject:{color:colors.accent,fontSize:10,fontWeight:"800"},meta:{color:colors.muted,fontSize:10,marginTop:6},body:{color:colors.text,fontSize:12,lineHeight:18,marginTop:12},due:{flexDirection:"row",alignItems:"center",gap:7,marginTop:12},dueText:{color:colors.accent,fontSize:10,fontWeight:"800"},archive:{flexDirection:"row",alignItems:"center",gap:6,alignSelf:"flex-start",paddingHorizontal:11,paddingVertical:8,borderRadius:9,borderWidth:1,borderColor:colors.border,marginTop:12},archiveText:{color:colors.warning,fontSize:10,fontWeight:"800"},empty:{alignItems:"center",padding:25,gap:9,backgroundColor:colors.surface,borderRadius:14,borderWidth:1,borderColor:colors.border},notice:{padding:15,borderRadius:14,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border},error:{color:"#ffaaaa",fontSize:12},retry:{color:colors.accent,fontWeight:"800",marginTop:9}
});
