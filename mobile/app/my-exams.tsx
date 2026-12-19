import { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { colors } from "../src/theme";
import { getInstitutionExaminations, listInstitutionMemberships, registerForInstitutionExam, type InstitutionExam, type InstitutionExamMark, type InstitutionExamRegistration, type InstitutionExamSubject } from "../src/api";

export default function StudentExamsScreen() {
  const [institutionId, setInstitutionId] = useState("");
  const [exams, setExams] = useState<InstitutionExam[]>([]);
  const [subjects, setSubjects] = useState<InstitutionExamSubject[]>([]);
  const [registrations, setRegistrations] = useState<InstitutionExamRegistration[]>([]);
  const [marks, setMarks] = useState<InstitutionExamMark[]>([]);
  const [busy, setBusy] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [savingId, setSavingId] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async (quiet = false) => {
    quiet ? setRefreshing(true) : setBusy(true);
    setError("");
    try {
      const memberships = await listInstitutionMemberships();
      const student = (memberships.memberships || []).find(item => item.status === "active" && item.role === "student");
      if (!student) throw new Error("No active student membership was found. Join your school using its SecureID invitation.");
      setInstitutionId(student.institutionId);
      const data = await getInstitutionExaminations(student.institutionId);
      setExams(data.exams); setSubjects(data.subjects); setRegistrations(data.registrations); setMarks(data.marks); setLoaded(true);
    } catch (e: any) { setError(e?.message || "Examination details could not be loaded."); }
    finally { setBusy(false); setRefreshing(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const register = (exam: InstitutionExam) => Alert.alert("Register for examination?", "SecureID will check your registration window, fee clearance and required course enrollments before submitting.", [
    { text: "Cancel", style: "cancel" },
    { text: "Register", onPress: async () => {
      setSavingId(exam.id); setError("");
      try {
        await registerForInstitutionExam(institutionId, exam.id);
        Alert.alert("Registration submitted", "Your examination registration is awaiting institution approval.");
        await load(true);
      } catch (e: any) { setError(e?.message || "Examination registration failed."); }
      finally { setSavingId(""); }
    } },
  ]);

  const registrationFor = (examId: string) => registrations.find(item => item.examId === examId);
  const subjectsFor = (examId: string) => subjects.filter(item => item.examId === examId);
  const marksFor = (examId: string) => marks.filter(item => item.examId === examId);
  const summary = useMemo(() => {
    const published = exams.filter(exam => exam.status === "published");
    return { upcoming: exams.filter(exam => ["registration_open","scheduled","marks_entry"].includes(exam.status)).length, results: published.length };
  }, [exams]);

  return <SafeAreaView style={styles.safe}>
    <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} tintColor={colors.accent}/>}>
      <Pressable onPress={() => router.back()} style={styles.back}><Ionicons name="arrow-back" size={20} color={colors.text}/><Text style={styles.backText}>Home</Text></Pressable>
      <Text style={styles.eyebrow}>SECUREID · STUDENT ACADEMICS</Text><Text style={styles.title}>Exams & results</Text>
      <Text style={styles.subtitle}>View exam schedules, register during open windows and check results published by your school.</Text>
      {busy ? <View style={styles.loading}><ActivityIndicator color={colors.accent}/><Text style={styles.muted}>Loading examinations…</Text></View> : null}
      {!busy && error ? <View style={styles.notice}><Text style={styles.error}>{error}</Text><Pressable onPress={() => load()}><Text style={styles.retry}>Refresh data</Text></Pressable></View> : null}
      {!busy && loaded ? <>
        <View style={styles.metrics}><View style={styles.metric}><Text style={styles.metricValue}>{summary.upcoming}</Text><Text style={styles.metricLabel}>Upcoming / active</Text></View><View style={styles.metric}><Text style={styles.metricValue}>{summary.results}</Text><Text style={styles.metricLabel}>Published results</Text></View></View>
        <Text style={styles.sectionTitle}>Your examination calendar</Text>
        {exams.length ? exams.map(exam => {
          const registration = registrationFor(exam.id);
          const examSubjects = subjectsFor(exam.id);
          const examMarks = marksFor(exam.id);
          const totalMarks = examMarks.reduce((sum,item) => sum + item.totalMarksHundredths,0);
          const obtained = examMarks.reduce((sum,item) => sum + item.marksHundredths,0);
          const passed = examMarks.length > 0 && examMarks.every(item => item.marksHundredths >= item.passingMarksHundredths);
          const percentage = totalMarks ? obtained / totalMarks * 100 : 0;
          return <View key={exam.id} style={styles.examCard}>
            <View style={styles.examTop}><Text style={styles.examTitle}>{exam.title}</Text><Text style={styles.status}>{exam.status.replaceAll("_"," ")}</Text></View>
            <Text style={styles.meta}>{exam.academicYear}{exam.term ? " · " + exam.term : ""}</Text>
            <Text style={styles.detail}>Starts {new Date(exam.startsAt).toLocaleString()}</Text>
            <Text style={styles.detail}>{examSubjects.length} subjects scheduled</Text>
            {examSubjects.map(subject => <View key={subject.id} style={styles.subjectRow}><View style={{flex:1}}><Text style={styles.subjectTitle}>{subject.subjectCode} · {subject.title}</Text><Text style={styles.meta}>{subject.examDate} · {subject.startsAt.slice(11,16)}–{subject.endsAt.slice(11,16)}{subject.venue ? " · " + subject.venue : ""}</Text></View></View>)}
            {registration ? <View style={styles.registration}><Ionicons name={registration.status === "approved" ? "checkmark-circle" : registration.status === "rejected" ? "close-circle" : "time"} size={17} color={registration.status === "approved" ? colors.accent : colors.warning}/><View style={{flex:1}}><Text style={styles.registrationTitle}>Registration {registration.status}</Text><Text style={styles.meta}>{registration.rollNumber ? "Roll number: " + registration.rollNumber : "Submitted " + new Date(registration.registeredAt).toLocaleDateString()}</Text></View></View> : exam.status === "registration_open" ? <Pressable accessibilityRole="button" disabled={!!savingId} onPress={() => register(exam)} style={[styles.submit, savingId === exam.id && styles.disabled]}><Text style={styles.submitText}>{savingId === exam.id ? "Submitting…" : "Register for this exam"}</Text></Pressable> : <Text style={styles.muted}>{exam.status === "draft" ? "Registration has not opened yet." : exam.status === "cancelled" ? "This examination was cancelled." : "Registration is closed."}</Text>}
            {exam.status === "published" && registration?.status === "approved" ? <View style={styles.resultCard}>
              <Text style={styles.resultHeading}>Published result</Text>
              {examMarks.map(mark => <View key={mark.subjectId} style={styles.markRow}><Text style={styles.markName}>{mark.subjectTitle}</Text><Text style={styles.markValue}>{(mark.marksHundredths/100).toFixed(2)} / {(mark.totalMarksHundredths/100).toFixed(2)}</Text></View>)}
              {examMarks.length ? <><View style={styles.totalRow}><Text style={styles.totalLabel}>Overall score</Text><Text style={styles.totalValue}>{(obtained/100).toFixed(2)} / {(totalMarks/100).toFixed(2)} ({percentage.toFixed(2)}%)</Text></View><Text style={[styles.resultStatus,passed ? styles.pass : styles.fail]}>{passed ? "PASS" : "NOT PASS"}</Text></> : <Text style={styles.muted}>The published result statement is not available yet.</Text>}
            </View> : null}
          </View>;
        }) : <View style={styles.empty}><Ionicons name="school-outline" size={26} color={colors.muted}/><Text style={styles.muted}>Your institution has not published any examinations yet.</Text></View>}
      </> : null}
    </ScrollView>
  </SafeAreaView>;
}
const styles=StyleSheet.create({
 safe:{flex:1,backgroundColor:colors.background},content:{padding:18,paddingBottom:42},back:{flexDirection:"row",alignItems:"center",gap:8,paddingVertical:8,marginBottom:18},backText:{color:colors.text,fontSize:13,fontWeight:"700"},eyebrow:{color:colors.accent,fontSize:10,fontWeight:"800",letterSpacing:1.4},title:{color:colors.text,fontSize:27,fontWeight:"900",marginTop:7},subtitle:{color:colors.muted,fontSize:13,lineHeight:19,marginTop:6,marginBottom:18},loading:{padding:28,alignItems:"center",gap:10},muted:{color:colors.muted,fontSize:10,lineHeight:16},metrics:{flexDirection:"row",gap:10,marginBottom:18},metric:{flex:1,padding:14,borderRadius:14,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border},metricValue:{color:colors.text,fontSize:23,fontWeight:"900"},metricLabel:{color:colors.muted,fontSize:10,marginTop:4},sectionTitle:{color:colors.text,fontSize:17,fontWeight:"900",marginBottom:10},examCard:{padding:14,borderRadius:15,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border,marginBottom:11},examTop:{flexDirection:"row",justifyContent:"space-between",gap:8,alignItems:"center"},examTitle:{color:colors.text,fontSize:14,fontWeight:"900",flex:1},status:{color:colors.accent,fontSize:9,fontWeight:"900",textTransform:"uppercase"},meta:{color:colors.muted,fontSize:10,marginTop:5},detail:{color:colors.text,fontSize:10,marginTop:6},subjectRow:{paddingVertical:9,borderTopWidth:1,borderTopColor:colors.border,marginTop:8},subjectTitle:{color:colors.text,fontSize:11,fontWeight:"800"},registration:{flexDirection:"row",alignItems:"center",gap:9,padding:11,borderRadius:11,backgroundColor:colors.background,marginTop:12},registrationTitle:{color:colors.text,fontSize:11,fontWeight:"800"},submit:{alignItems:"center",padding:13,borderRadius:11,backgroundColor:colors.accent,marginTop:13},submitText:{color:"#07111f",fontSize:11,fontWeight:"900"},disabled:{opacity:.45},resultCard:{padding:12,borderRadius:12,backgroundColor:colors.background,marginTop:13},resultHeading:{color:colors.accent,fontSize:12,fontWeight:"900",marginBottom:8},markRow:{flexDirection:"row",justifyContent:"space-between",paddingVertical:7,borderTopWidth:1,borderTopColor:colors.border},markName:{color:colors.text,fontSize:10,flex:1},markValue:{color:colors.text,fontSize:10,fontWeight:"800"},totalRow:{flexDirection:"row",justifyContent:"space-between",paddingVertical:10,borderTopWidth:1,borderTopColor:colors.border,marginTop:4},totalLabel:{color:colors.muted,fontSize:10},totalValue:{color:colors.text,fontSize:10,fontWeight:"900"},resultStatus:{fontSize:13,fontWeight:"900",marginTop:5},pass:{color:colors.accent},fail:{color:"#f18b8b"},empty:{alignItems:"center",padding:22,gap:8,borderRadius:14,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border},notice:{padding:15,borderRadius:14,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border},error:{color:"#ffaaaa",fontSize:12},retry:{color:colors.accent,fontWeight:"800",marginTop:9}
});
