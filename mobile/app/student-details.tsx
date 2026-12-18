import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { router, useLocalSearchParams } from "expo-router";
import { colors } from "../src/theme";
import { formatStudentStatusLabel } from "../src/format-label.mjs";
import { deleteStudentGuardian, getStudentGuardians, getStudentOffboardingSummary, getStudentStatusHistory, listInstitutionMemberships, saveInstitutionStudentProfile, saveStudentGuardian, type InstitutionStudentGuardian, type InstitutionStudentOffboardingSummary, type InstitutionStudentStatusHistory } from "../src/api";

const relationships = ["parent", "guardian", "spouse", "sibling", "other"] as const;
export default function StudentDetailsScreen() {
  const params = useLocalSearchParams<{ institutionId?: string; studentUserId?: string; studentEmail?: string; studentNumber?: string }>();
  const institutionId = String(params.institutionId || "");
  const studentUserId = String(params.studentUserId || "");
  const studentEmail = String(params.studentEmail || "Student");
  const studentNumber = String(params.studentNumber || "");
  const [guardians, setGuardians] = useState<InstitutionStudentGuardian[]>([]);
  const [history, setHistory] = useState<InstitutionStudentStatusHistory[]>([]);
  const [offboarding, setOffboarding] = useState<InstitutionStudentOffboardingSummary | null>(null);
  const [studentStatus, setStudentStatus] = useState<"active" | "graduated" | "suspended" | "withdrawn">("active");
  const [statusReason, setStatusReason] = useState("");
  const [canManage, setCanManage] = useState(false);
  const [busy, setBusy] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState("");
  const [fullName, setFullName] = useState("");
  const [relationship, setRelationship] = useState<InstitutionStudentGuardian["relationship"]>("parent");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [primary, setPrimary] = useState(true);

  const load = useCallback(async (quiet = false) => {
    if (!institutionId || !studentUserId) { setError("Student details link is incomplete. Return to the school directory and open the student again."); setBusy(false); return; }
    quiet ? setRefreshing(true) : setBusy(true); setError("");
    try {
      const memberships = await listInstitutionMemberships();
      const activeAdmin = (memberships.memberships || []).some(x => x.institutionId === institutionId && x.status === "active" && x.role === "institution_admin");
      if (!activeAdmin) throw new Error("An active institution administrator membership is required.");
      const [g, h, o] = await Promise.all([getStudentGuardians(institutionId, studentUserId), getStudentStatusHistory(institutionId, studentUserId), getStudentOffboardingSummary(institutionId, studentUserId)]);
      setGuardians(g.guardians); setCanManage(g.canManage); setHistory(h); setOffboarding(o); setStudentStatus(o.student.status);
    } catch (e: any) { setError(e?.message || "Student details could not be loaded."); }
    finally { setBusy(false); setRefreshing(false); }
  }, [institutionId, studentUserId]);
  useEffect(() => { void load(); }, [load]);

  const resetForm = () => { setEditingId(""); setFullName(""); setRelationship("parent"); setEmail(""); setPhone(""); setPrimary(!guardians.some(x => !!x.isPrimary)); };
  const edit = (item: InstitutionStudentGuardian) => { setEditingId(item.id); setFullName(item.fullName); setRelationship(item.relationship); setEmail(item.email || ""); setPhone(item.phone || ""); setPrimary(!!item.isPrimary); };
  const save = async () => {
    if (fullName.trim().length < 2) { Alert.alert("Name required", "Enter the guardian's full name."); return; }
    if (!email.trim() && !phone.trim()) { Alert.alert("Contact required", "Enter at least an email address or phone number."); return; }
    setSaving(true);
    try {
      await saveStudentGuardian(institutionId, studentUserId, { fullName: fullName.trim(), relationship, email: email.trim() || null, phone: phone.trim() || null, isPrimary: primary }, editingId || undefined);
      resetForm(); await load(true);
    } catch (e: any) { Alert.alert("Could not save guardian", e?.message || "Check the details and try again."); }
    finally { setSaving(false); }
  };
  const saveStatus = async () => {
    if (!offboarding) return;
    if (studentStatus !== offboarding.student.status && statusReason.trim().length < 5) {
      Alert.alert("Reason required", "Enter at least 5 characters explaining this student status change.");
      return;
    }
    setSaving(true);
    try {
      await saveInstitutionStudentProfile(institutionId, studentUserId, {
        studentNumber: offboarding.student.studentNumber,
        department: offboarding.student.department,
        program: offboarding.student.program,
        academicYear: offboarding.student.academicYear,
        status: studentStatus,
        statusReason: statusReason.trim(),
      });
      setStatusReason("");
      await load(true);
      Alert.alert("Student record updated", studentStatus === "graduated" || studentStatus === "withdrawn"
        ? "Institution access is suspended, active course enrolments are withdrawn, parent links are revoked and historical records are retained."
        : "Student status updated.");
    } catch (e: any) {
      Alert.alert("Could not update student status", e?.message || "Please try again.");
    } finally { setSaving(false); }
  };

  const remove = (item: InstitutionStudentGuardian) => Alert.alert("Delete guardian contact?", "This removes only this student's guardian contact and records the action in the institution audit trail.", [
    { text: "Cancel", style: "cancel" },
    { text: "Delete", style: "destructive", onPress: async () => {
      try { await deleteStudentGuardian(institutionId, studentUserId, item.id); await load(true); }
      catch (e: any) { Alert.alert("Could not delete contact", e?.message || "Please try again."); }
    } },
  ]);

  return <SafeAreaView style={styles.safe}>
    <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} tintColor={colors.accent}/>}>
      <Pressable onPress={() => router.back()} style={styles.back}><Ionicons name="arrow-back" size={20} color={colors.text}/><Text style={styles.backText}>School workspace</Text></Pressable>
      <Text style={styles.eyebrow}>SECUREID · STUDENT RECORD</Text><Text style={styles.title}>Student details</Text>
      <View style={styles.profile}><Ionicons name="person-circle-outline" size={38} color={colors.accent}/><View style={{flex:1}}><Text style={styles.student}>{studentEmail}</Text><Text style={styles.muted}>{studentNumber ? "Student number: "+studentNumber : "Institution-linked student account"}</Text></View></View>
      {busy ? <View style={styles.loading}><ActivityIndicator color={colors.accent}/><Text style={styles.muted}>Loading secure student records…</Text></View> : null}
      {!busy && error ? <View style={styles.notice}><Text style={styles.error}>{error}</Text><Pressable onPress={() => load()}><Text style={styles.retry}>Try again</Text></Pressable></View> : null}
      {!busy && !error ? <>
        <View style={styles.sectionHead}><Text style={styles.sectionTitle}>Guardian contacts</Text><Text style={styles.count}>{guardians.length} contacts</Text></View>
        {guardians.map(item => <View key={item.id} style={styles.card}>
          <View style={styles.cardTop}><Text style={styles.guardian}>{item.fullName}</Text>{!!item.isPrimary ? <Text style={styles.primary}>PRIMARY</Text> : null}</View>
          <Text style={styles.meta}>{formatStudentStatusLabel(item.relationship)}</Text>
          {item.email ? <Text style={styles.meta}>{item.email}</Text> : null}{item.phone ? <Text style={styles.meta}>{item.phone}</Text> : null}
          {canManage ? <View style={styles.actions}><Pressable onPress={() => edit(item)} style={styles.secondary}><Text style={styles.secondaryText}>Edit</Text></Pressable><Pressable onPress={() => remove(item)} style={styles.danger}><Text style={styles.dangerText}>Delete</Text></Pressable></View> : null}
        </View>)}
        {!guardians.length ? <View style={styles.empty}><Ionicons name="people-outline" size={26} color={colors.muted}/><Text style={styles.emptyTitle}>No guardian contacts yet</Text><Text style={styles.muted}>Add a parent or guardian contact to this student's record.</Text></View> : null}
        {canManage ? <View style={styles.form}>
          <Text style={styles.formTitle}>{editingId ? "Edit guardian contact" : "Add guardian contact"}</Text>
          <Text style={styles.label}>Full name</Text><TextInput value={fullName} onChangeText={setFullName} placeholder="Guardian full name" placeholderTextColor={colors.muted} style={styles.input} maxLength={120}/>
          <Text style={styles.label}>Relationship</Text><View style={styles.relationships}>{relationships.map(item => <Pressable key={item} onPress={() => setRelationship(item)} style={[styles.choice, relationship === item && styles.choiceActive]}><Text style={[styles.choiceText, relationship === item && styles.choiceTextActive]}>{formatStudentStatusLabel(item)}</Text></Pressable>)}</View>
          <Text style={styles.label}>Email (optional)</Text><TextInput value={email} onChangeText={setEmail} placeholder="guardian@example.com" placeholderTextColor={colors.muted} autoCapitalize="none" keyboardType="email-address" style={styles.input} maxLength={254}/>
          <Text style={styles.label}>Phone (optional)</Text><TextInput value={phone} onChangeText={setPhone} placeholder="+91…" placeholderTextColor={colors.muted} keyboardType="phone-pad" style={styles.input} maxLength={30}/>
          <Pressable onPress={() => setPrimary(x => !x)} style={styles.primaryToggle}><Ionicons name={primary ? "checkbox" : "square-outline"} size={20} color={colors.accent}/><Text style={styles.meta}>Set as primary guardian</Text></Pressable>
          <Pressable disabled={saving} onPress={save} style={[styles.saveButton, saving && styles.disabled]}><Text style={styles.saveText}>{saving ? "Saving…" : editingId ? "Save changes" : "Add guardian"}</Text></Pressable>
          {editingId ? <Pressable onPress={resetForm} style={styles.cancel}><Text style={styles.meta}>Cancel editing</Text></Pressable> : null}
        </View> : null}
        <View style={styles.form}>
          <Text style={styles.formTitle}>Student offboarding & retention</Text>
          {offboarding ? <>
            <Text style={styles.meta}>Current status: {formatStudentStatusLabel(offboarding.student.status)} · Institution access: {formatStudentStatusLabel(offboarding.membershipStatus)}</Text>
            <View style={styles.relationships}>{(["active","graduated","suspended","withdrawn"] as const).map(item=><Pressable key={item} onPress={()=>setStudentStatus(item)} disabled={!canManage||saving} style={[styles.choice,studentStatus===item&&styles.choiceActive]}><Text style={[styles.choiceText,studentStatus===item&&styles.choiceTextActive]}>{formatStudentStatusLabel(item)}</Text></Pressable>)}</View>
            {canManage ? <>
              <Text style={styles.label}>Reason for status change (required, min 5 characters)</Text>
              <TextInput value={statusReason} onChangeText={setStatusReason} maxLength={500} multiline placeholder="Record the reason for graduation, withdrawal or suspension." placeholderTextColor={colors.muted} style={styles.input}/>
              <Pressable disabled={saving||studentStatus===offboarding.student.status} onPress={saveStatus} style={[styles.saveButton,(saving||studentStatus===offboarding.student.status)&&styles.disabled]}><Text style={styles.saveText}>{saving?"Saving…":"Save student status"}</Text></Pressable>
            </>:null}
            <Text style={styles.meta}>Retained records: {offboarding.records.courseEnrollments} course enrolments · {offboarding.records.attendance} attendance · {offboarding.records.feeInvoices} fee invoices · {offboarding.records.assessmentResults} exam results · {offboarding.records.reviewSubmissions} review submissions · {offboarding.records.parentLinks} parent links</Text>
            <Text style={styles.footnote}>Graduated/withdrawn students lose school access; active course enrolments are withdrawn and parent-portal links revoked. Attendance, fees, exams and review history remain retained. SecureID does not automatically delete these records.</Text>
            {offboarding.history.map(item=><Text key={item.id} style={styles.small}>Offboarding: {item.details.status} · {item.details.courseEnrollmentsWithdrawn||0} courses withdrawn · {item.details.parentLinksRevoked||0} parent links revoked · {item.details.fileConsentsRevoked||0} file consents revoked · {new Date(item.createdAt).toLocaleString("en-IN")}</Text>)}
          </>:<Text style={styles.muted}>Offboarding summary is unavailable.</Text>}
        </View>
        <Text style={styles.sectionTitle}>Student status history</Text>
        {history.map(item => <View key={item.id} style={styles.history}>
          <View style={styles.historyDot}/><View style={{flex:1}}><Text style={styles.historyTitle}>{formatStudentStatusLabel(item.fromStatus)} → {formatStudentStatusLabel(item.toStatus)}</Text><Text style={styles.meta}>{item.reason}</Text><Text style={styles.small}>{new Date(item.changedAt).toLocaleString("en-IN")} · {item.changedBy}</Text></View>
        </View>)}
        {!history.length ? <View style={styles.empty}><Text style={styles.muted}>No status changes have been recorded for this student.</Text></View> : null}
        <Text style={styles.footnote}>Guardian changes are limited to active institution administrators. Student status history is read-only and institution-scoped.</Text>
      </> : null}
    </ScrollView>
  </SafeAreaView>;
}
const styles=StyleSheet.create({
 safe:{flex:1,backgroundColor:colors.background},content:{padding:18,paddingBottom:40},back:{flexDirection:"row",alignItems:"center",gap:8,paddingVertical:8,marginBottom:16},backText:{color:colors.text,fontSize:13,fontWeight:"700"},
 eyebrow:{color:colors.accent,fontSize:10,fontWeight:"800",letterSpacing:1.4},title:{color:colors.text,fontSize:27,fontWeight:"900",marginTop:7},profile:{flexDirection:"row",alignItems:"center",gap:12,padding:15,backgroundColor:colors.surface,borderRadius:14,borderWidth:1,borderColor:colors.border,marginTop:16,marginBottom:20},student:{color:colors.text,fontSize:14,fontWeight:"800"},muted:{color:colors.muted,fontSize:11,lineHeight:17,marginTop:4},loading:{padding:26,alignItems:"center",gap:10},notice:{padding:15,backgroundColor:colors.surface,borderRadius:13,borderWidth:1,borderColor:colors.border},error:{color:"#ffaaaa",fontSize:12},retry:{color:colors.accent,fontWeight:"800",marginTop:9},
 sectionHead:{flexDirection:"row",alignItems:"center",justifyContent:"space-between",marginBottom:10},sectionTitle:{color:colors.text,fontSize:16,fontWeight:"900",marginTop:18,marginBottom:10},count:{color:colors.accent,fontSize:11,fontWeight:"800"},card:{padding:14,borderRadius:13,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border,marginBottom:9},cardTop:{flexDirection:"row",alignItems:"center",justifyContent:"space-between",gap:8},guardian:{color:colors.text,fontSize:14,fontWeight:"800"},primary:{color:"#8fe2c4",fontSize:9,fontWeight:"900"},meta:{color:colors.muted,fontSize:11,lineHeight:17,marginTop:5},actions:{flexDirection:"row",gap:8,marginTop:12},secondary:{paddingVertical:8,paddingHorizontal:14,borderRadius:8,backgroundColor:"#1b3546"},secondaryText:{color:colors.accent,fontSize:11,fontWeight:"800"},danger:{paddingVertical:8,paddingHorizontal:14,borderRadius:8,backgroundColor:"#49272d"},dangerText:{color:"#ffb1b1",fontSize:11,fontWeight:"800"},empty:{padding:20,alignItems:"center",gap:5,backgroundColor:colors.surface,borderRadius:13,borderWidth:1,borderColor:colors.border,marginBottom:12},emptyTitle:{color:colors.text,fontSize:13,fontWeight:"800"},form:{padding:15,backgroundColor:colors.surface,borderRadius:14,borderWidth:1,borderColor:colors.border,marginTop:14},formTitle:{color:colors.text,fontSize:15,fontWeight:"900",marginBottom:8},label:{color:colors.text,fontSize:11,fontWeight:"800",marginTop:12,marginBottom:6},input:{backgroundColor:"#101d2a",borderWidth:1,borderColor:colors.border,borderRadius:9,paddingHorizontal:12,paddingVertical:11,color:colors.text,fontSize:12},relationships:{flexDirection:"row",flexWrap:"wrap",gap:6},choice:{paddingHorizontal:10,paddingVertical:8,borderRadius:8,borderWidth:1,borderColor:colors.border},choiceActive:{borderColor:colors.accent,backgroundColor:"#153444"},choiceText:{color:colors.muted,fontSize:10,fontWeight:"700"},choiceTextActive:{color:colors.accent},primaryToggle:{flexDirection:"row",alignItems:"center",gap:8,marginTop:14},saveButton:{alignItems:"center",padding:13,borderRadius:10,backgroundColor:"#164b3c",marginTop:16},saveText:{color:"#9ce8ca",fontSize:12,fontWeight:"900"},cancel:{alignItems:"center",padding:10},disabled:{opacity:.45},history:{flexDirection:"row",gap:10,padding:13,backgroundColor:colors.surface,borderRadius:11,marginBottom:8},historyDot:{width:8,height:8,borderRadius:4,backgroundColor:colors.accent,marginTop:5},historyTitle:{color:colors.text,fontSize:12,fontWeight:"800"},small:{color:colors.muted,fontSize:9,marginTop:5},footnote:{color:colors.muted,fontSize:10,lineHeight:16,marginTop:18}
});
