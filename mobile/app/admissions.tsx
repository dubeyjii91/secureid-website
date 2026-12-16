import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { colors } from "../src/theme";
import { getInstitutionAdmissions, listInstitutionMemberships, reviewInstitutionAdmission, type InstitutionAdmission } from "../src/api";

const statusLabel = (status: string) => status.replaceAll("_", " ").replace(/\\b\\w/g, c => c.toUpperCase());
export default function AdmissionsScreen() {
  const [institutionId, setInstitutionId] = useState("");
  const [rows, setRows] = useState<InstitutionAdmission[]>([]);
  const [busy, setBusy] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [working, setWorking] = useState("");
  const load = useCallback(async (quiet = false) => {
    quiet ? setRefreshing(true) : setBusy(true);
    setError("");
    try {
      const memberships = await listInstitutionMemberships();
      const admin = (memberships.memberships || []).find(x => x.status === "active" && x.role === "institution_admin");
      if (!admin) throw new Error("An active institution administrator membership is required.");
      setInstitutionId(admin.institutionId);
      setRows(await getInstitutionAdmissions(admin.institutionId));
    } catch (e: any) { setError(e?.message || "Admission requests could not be loaded."); }
    finally { setBusy(false); setRefreshing(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const act = (item: InstitutionAdmission, status: "approved" | "rejected" | "needs_correction") => {
    const title = status === "approved" ? "Approve admission?" : status === "rejected" ? "Reject admission?" : "Request correction?";
    const message = status === "approved" ? "This will create the student's institution membership." : "This decision will be recorded in the admission audit trail.";
    Alert.alert(title, message, [
      { text: "Cancel", style: "cancel" },
      { text: "Continue", style: status === "rejected" ? "destructive" : "default", onPress: async () => {
        setWorking(item.id);
        try { await reviewInstitutionAdmission(institutionId, item.id, status); await load(true); }
        catch (e: any) { Alert.alert("Could not update request", e?.message || "Please try again."); }
        finally { setWorking(""); }
      } },
    ]);
  };
  const pending = rows.filter(x => x.status === "submitted" || x.status === "needs_correction").length;
  return <SafeAreaView style={styles.safe}>
    <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} tintColor={colors.accent}/>}>
      <Pressable onPress={() => router.back()} style={styles.back}><Ionicons name="arrow-back" size={20} color={colors.text}/><Text style={styles.backText}>School workspace</Text></Pressable>
      <Text style={styles.eyebrow}>SECUREID · ADMISSIONS</Text><Text style={styles.title}>Admission requests</Text>
      <Text style={styles.subtitle}>Review applicant details and record an auditable decision.</Text>
      <View style={styles.summary}><View><Text style={styles.summaryValue}>{pending}</Text><Text style={styles.summaryLabel}>Pending review</Text></View><View><Text style={styles.summaryValue}>{rows.length}</Text><Text style={styles.summaryLabel}>Total applications</Text></View></View>
      {busy ? <View style={styles.loading}><ActivityIndicator color={colors.accent}/><Text style={styles.muted}>Loading applications…</Text></View> : null}
      {!busy && error ? <View style={styles.notice}><Text style={styles.error}>{error}</Text><Pressable onPress={() => load()}><Text style={styles.retry}>Try again</Text></Pressable></View> : null}
      {!busy && !error && !rows.length ? <View style={styles.empty}><Ionicons name="documents-outline" size={30} color={colors.muted}/><Text style={styles.emptyTitle}>No admission requests yet</Text><Text style={styles.muted}>New applications will appear here after students submit them.</Text></View> : null}
      {!busy && !error ? rows.map(item => <View key={item.id} style={styles.card}>
        <View style={styles.cardTop}><Text style={styles.name}>{item.fullName}</Text><Text style={[styles.status, item.status === "approved" ? styles.good : item.status === "rejected" ? styles.bad : styles.pending]}>{statusLabel(item.status)}</Text></View>
        <Text style={styles.email}>{item.studentEmail}</Text>
        <View style={styles.details}><Text style={styles.detail}>{item.course} · {item.department}</Text><Text style={styles.detail}>Academic year: {item.academicYear}</Text><Text style={styles.detail}>Admission year: {item.admissionYear}</Text>{item.studentNumber ? <Text style={styles.detail}>Student number: {item.studentNumber}</Text> : null}{item.message ? <Text style={styles.message}>Applicant note: {item.message}</Text> : null}</View>
        {item.reviewNote ? <Text style={styles.reviewNote}>Review note: {item.reviewNote}</Text> : null}
        {(item.status === "submitted" || item.status === "needs_correction") ? <View style={styles.actions}>
          <Pressable disabled={!!working} style={styles.approve} onPress={() => act(item, "approved")}><Text style={styles.actionText}>{working === item.id ? "Saving…" : "Approve"}</Text></Pressable>
          <Pressable disabled={!!working} style={styles.correct} onPress={() => act(item, "needs_correction")}><Text style={styles.correctText}>Correction</Text></Pressable>
          <Pressable disabled={!!working} style={styles.reject} onPress={() => act(item, "rejected")}><Text style={styles.rejectText}>Reject</Text></Pressable>
        </View> : null}
      </View>) : null}
      <Text style={styles.footnote}>Approving an application creates the student membership through the existing server-side admission workflow. All decisions remain institution-scoped and audited.</Text>
    </ScrollView>
  </SafeAreaView>;
}
const styles = StyleSheet.create({
 safe:{flex:1,backgroundColor:colors.background},content:{padding:18,paddingBottom:42},back:{flexDirection:"row",alignItems:"center",gap:8,paddingVertical:8,marginBottom:18},backText:{color:colors.text,fontSize:13,fontWeight:"700"},
 eyebrow:{color:colors.accent,fontSize:10,fontWeight:"800",letterSpacing:1.4},title:{color:colors.text,fontSize:27,fontWeight:"900",marginTop:7},subtitle:{color:colors.muted,fontSize:13,lineHeight:19,marginTop:6},
 summary:{flexDirection:"row",gap:12,marginTop:18,marginBottom:16},summaryValue:{color:colors.text,fontSize:23,fontWeight:"900"},summaryLabel:{color:colors.muted,fontSize:11,marginTop:3},loading:{padding:28,alignItems:"center",gap:10},muted:{color:colors.muted,fontSize:12,lineHeight:18},
 card:{padding:15,borderRadius:17,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border,marginBottom:12},cardTop:{flexDirection:"row",alignItems:"center",justifyContent:"space-between",gap:8},name:{color:colors.text,fontSize:16,fontWeight:"800",flex:1},email:{color:colors.muted,fontSize:11,marginTop:5},status:{fontSize:9,fontWeight:"800",paddingHorizontal:9,paddingVertical:5,borderRadius:9,overflow:"hidden"},good:{color:"#57d6a5",backgroundColor:"#16372f"},bad:{color:"#ff9292",backgroundColor:"#422629"},pending:{color:"#f0c978",backgroundColor:"#3b3423"},
 details:{gap:5,marginTop:13},detail:{color:colors.text,fontSize:12},message:{color:colors.muted,fontSize:11,lineHeight:17,marginTop:5},reviewNote:{color:colors.muted,fontSize:11,marginTop:10},
 actions:{flexDirection:"row",gap:8,marginTop:15,flexWrap:"wrap"},approve:{paddingHorizontal:15,paddingVertical:10,borderRadius:10,backgroundColor:"#164b3c"},actionText:{color:"#9ce8ca",fontSize:11,fontWeight:"800"},correct:{paddingHorizontal:14,paddingVertical:10,borderRadius:10,backgroundColor:"#3d3522"},correctText:{color:"#f0d28b",fontSize:11,fontWeight:"800"},reject:{paddingHorizontal:14,paddingVertical:10,borderRadius:10,backgroundColor:"#43272b"},rejectText:{color:"#ffaaaa",fontSize:11,fontWeight:"800"},
 empty:{alignItems:"center",padding:30,gap:9,backgroundColor:colors.surface,borderRadius:16,borderWidth:1,borderColor:colors.border},emptyTitle:{color:colors.text,fontSize:15,fontWeight:"800"},notice:{padding:16,backgroundColor:colors.surface,borderRadius:14,borderWidth:1,borderColor:colors.border},error:{color:"#ffaaaa",fontSize:12},retry:{color:colors.accent,fontWeight:"800",marginTop:10},footnote:{color:colors.muted,fontSize:10,lineHeight:16,marginTop:10}
});
