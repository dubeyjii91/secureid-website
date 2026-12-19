import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { colors } from "../src/theme";
import {
  createInstitutionExam, createInstitutionExamSubject, getInstitutionCourses, getInstitutionExaminations,
  listInstitutionMemberships, updateInstitutionExamStatus,
  type InstitutionCourse, type InstitutionExam, type InstitutionExamRegistration, type InstitutionExamSubject,
} from "../src/api";

const dateTime = (date: string, time: string) => new Date(date + "T" + time + ":00").toISOString();
const statusLabel = (value: string) => value.replaceAll("_", " ").replace(/\b\w/g, value => value.toUpperCase());
export default function ExaminationsScreen() {
  const [institutionId, setInstitutionId] = useState("");
  const [courses, setCourses] = useState<InstitutionCourse[]>([]);
  const [exams, setExams] = useState<InstitutionExam[]>([]);
  const [subjects, setSubjects] = useState<InstitutionExamSubject[]>([]);
  const [registrations, setRegistrations] = useState<InstitutionExamRegistration[]>([]);
  const [selectedExamId, setSelectedExamId] = useState("");
  const [busy, setBusy] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [examDraft, setExamDraft] = useState({ title: "", academicYear: "2026-2027", term: "", examDate: "", startsAt: "09:00", endsAt: "12:00" });
  const [subjectDraft, setSubjectDraft] = useState({ courseId: "", subjectCode: "", title: "", examDate: "", startsAt: "09:00", endsAt: "12:00", venue: "", totalMarks: "100", passingMarks: "40" });

  const load = useCallback(async (quiet = false) => {
    quiet ? setRefreshing(true) : setBusy(true);
    setError("");
    try {
      const memberships = await listInstitutionMemberships();
      const admin = (memberships.memberships || []).find(item => item.status === "active" && item.role === "institution_admin");
      if (!admin) throw new Error("An active institution administrator membership is required.");
      setInstitutionId(admin.institutionId);
      const [data, courseRows] = await Promise.all([getInstitutionExaminations(admin.institutionId), getInstitutionCourses(admin.institutionId)]);
      setExams(data.exams); setSubjects(data.subjects); setRegistrations(data.registrations); setCourses(courseRows); setLoaded(true);
      setSelectedExamId(current => data.exams.some(item => item.id === current) ? current : data.exams.find(item => item.status === "draft" || item.status === "registration_open")?.id || data.exams[0]?.id || "");
    } catch (e: any) { setError(e?.message || "Examination workspace could not be loaded."); }
    finally { setBusy(false); setRefreshing(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const createExam = async () => {
    if (!institutionId) return;
    if (examDraft.title.trim().length < 3 || !/^20\d{2}-20\d{2}$/.test(examDraft.academicYear.trim()) || !/^\d{4}-\d{2}-\d{2}$/.test(examDraft.examDate) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(examDraft.startsAt) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(examDraft.endsAt) || examDraft.endsAt <= examDraft.startsAt) {
      setError("Enter a valid exam title, academic year, date and time range."); return;
    }
    setSaving(true); setError("");
    try {
      const result = await createInstitutionExam(institutionId, { title: examDraft.title.trim(), academicYear: examDraft.academicYear.trim(), term: examDraft.term.trim(), startsAt: dateTime(examDraft.examDate, examDraft.startsAt), endsAt: dateTime(examDraft.examDate, examDraft.endsAt), feeClearanceRequired: true });
      setSelectedExamId(result.exam.id);
      setExamDraft(current => ({ ...current, title: "", term: "" }));
      await load(true);
    } catch (e: any) { setError(e?.message || "Examination could not be created."); }
    finally { setSaving(false); }
  };

  const addSubject = async () => {
    if (!institutionId || !selectedExamId || !selectedExam || !["draft", "registration_open"].includes(selectedExam.status)) return;
    const total = Number(subjectDraft.totalMarks), passing = Number(subjectDraft.passingMarks);
    if (!subjectDraft.subjectCode.trim() || subjectDraft.title.trim().length < 2 || !/^\d{4}-\d{2}-\d{2}$/.test(subjectDraft.examDate) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(subjectDraft.startsAt) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(subjectDraft.endsAt) || subjectDraft.endsAt <= subjectDraft.startsAt || !Number.isFinite(total) || total <= 0 || !Number.isFinite(passing) || passing < 0 || passing > total) {
      setError("Enter valid subject details, date/time and marks limits."); return;
    }
    setSaving(true); setError("");
    try {
      await createInstitutionExamSubject(institutionId, selectedExamId, { courseId: subjectDraft.courseId || undefined, subjectCode: subjectDraft.subjectCode.trim().toUpperCase(), title: subjectDraft.title.trim(), examDate: subjectDraft.examDate, startsAt: dateTime(subjectDraft.examDate, subjectDraft.startsAt), endsAt: dateTime(subjectDraft.examDate, subjectDraft.endsAt), venue: subjectDraft.venue.trim(), totalMarks: total, passingMarks: passing });
      setSubjectDraft(current => ({ ...current, subjectCode: "", title: "", venue: "" }));
      await load(true);
    } catch (e: any) { setError(e?.message || "Exam subject could not be added."); }
    finally { setSaving(false); }
  };

  const transition = (exam: InstitutionExam, next: InstitutionExam["status"]) => {
    const action = next === "registration_open" ? "Open student registration?" : next === "scheduled" ? "Close registration and schedule this exam?" : next === "marks_entry" ? "Start marks entry?" : "Publish examination results?";
    const note = next === "published" ? "Publishing is blocked until marks are complete for every registered student." : "This change is recorded in the institution audit trail.";
    Alert.alert(action, note, [
      { text: "Cancel", style: "cancel" },
      { text: "Continue", style: "default", onPress: async () => {
        setSaving(true); setError("");
        try { await updateInstitutionExamStatus(institutionId, exam.id, next); await load(true); }
        catch (e: any) { setError(e?.message || "Examination status could not be updated."); }
        finally { setSaving(false); }
      } },
    ]);
  };

  const selectedExam = exams.find(item => item.id === selectedExamId);
  const countFor = (examId: string, status: string) => registrations.filter(item => item.examId === examId && item.status === status).length;

  return <SafeAreaView style={styles.safe}>
    <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} tintColor={colors.accent}/>}>
      <Pressable onPress={() => router.back()} style={styles.back}><Ionicons name="arrow-back" size={20} color={colors.text}/><Text style={styles.backText}>School workspace</Text></Pressable>
      <Text style={styles.eyebrow}>SECUREID · ACADEMICS</Text><Text style={styles.title}>Examination management</Text>
      <Text style={styles.subtitle}>Create exam schedules, add subjects, manage registration stages and publish results after marks are complete.</Text>
      {busy ? <View style={styles.loading}><ActivityIndicator color={colors.accent}/><Text style={styles.muted}>Loading examinations…</Text></View> : null}
      {!busy && error ? <View style={styles.notice}><Text style={styles.error}>{error}</Text><Pressable onPress={() => load()}><Text style={styles.retry}>Refresh data</Text></Pressable></View> : null}
      {!busy && loaded ? <>
        <View style={styles.form}>
          <Text style={styles.formTitle}>Create examination</Text>
          <Text style={styles.label}>Exam title</Text><TextInput accessibilityLabel="Exam title" value={examDraft.title} onChangeText={value => setExamDraft(current => ({ ...current, title: value }))} placeholder="e.g. Annual Examination" placeholderTextColor={colors.muted} style={styles.input} editable={!saving}/>
          <View style={styles.row}>
            <View style={styles.half}><Text style={styles.label}>Academic year</Text><TextInput accessibilityLabel="Exam academic year" value={examDraft.academicYear} onChangeText={value => setExamDraft(current => ({ ...current, academicYear: value }))} placeholder="2026-2027" placeholderTextColor={colors.muted} style={styles.input} editable={!saving}/></View>
            <View style={styles.half}><Text style={styles.label}>Term / semester</Text><TextInput accessibilityLabel="Exam term" value={examDraft.term} onChangeText={value => setExamDraft(current => ({ ...current, term: value }))} placeholder="Annual / Term 1" placeholderTextColor={colors.muted} style={styles.input} editable={!saving}/></View>
          </View>
          <Text style={styles.label}>Exam date (YYYY-MM-DD)</Text><TextInput accessibilityLabel="Exam date" value={examDraft.examDate} onChangeText={value => setExamDraft(current => ({ ...current, examDate: value }))} placeholder="2027-03-10" placeholderTextColor={colors.muted} style={styles.input} editable={!saving}/>
          <View style={styles.row}><View style={styles.half}><Text style={styles.label}>Starts (24-hour)</Text><TextInput accessibilityLabel="Exam start time" value={examDraft.startsAt} onChangeText={value => setExamDraft(current => ({ ...current, startsAt: value }))} placeholder="09:00" placeholderTextColor={colors.muted} style={styles.input} editable={!saving}/></View><View style={styles.half}><Text style={styles.label}>Ends (24-hour)</Text><TextInput accessibilityLabel="Exam end time" value={examDraft.endsAt} onChangeText={value => setExamDraft(current => ({ ...current, endsAt: value }))} placeholder="12:00" placeholderTextColor={colors.muted} style={styles.input} editable={!saving}/></View></View>
          <Pressable accessibilityRole="button" disabled={saving} onPress={createExam} style={[styles.submit, saving && styles.disabled]}><Text style={styles.submitText}>{saving ? "Saving…" : "Create examination"}</Text></Pressable>
        </View>

        <View style={styles.form}>
          <Text style={styles.formTitle}>Add subject to an examination</Text>
          <Text style={styles.label}>Select examination</Text>
          <View style={styles.chips}>{exams.filter(item => item.status === "draft" || item.status === "registration_open").map(item => <Pressable key={item.id} disabled={saving} onPress={() => setSelectedExamId(item.id)} style={[styles.chip, selectedExamId === item.id && styles.chipActive]}><Text style={[styles.chipText, selectedExamId === item.id && styles.chipTextActive]}>{item.title}</Text></Pressable>)}</View>
          <Text style={styles.label}>Subject name</Text><TextInput accessibilityLabel="Exam subject name" value={subjectDraft.title} onChangeText={value => setSubjectDraft(current => ({ ...current, title: value }))} placeholder="e.g. Mathematics" placeholderTextColor={colors.muted} style={styles.input} editable={!saving}/>
          <View style={styles.row}><View style={styles.half}><Text style={styles.label}>Subject code</Text><TextInput accessibilityLabel="Subject code" value={subjectDraft.subjectCode} onChangeText={value => setSubjectDraft(current => ({ ...current, subjectCode: value }))} placeholder="MATH-01" placeholderTextColor={colors.muted} style={styles.input} editable={!saving}/></View><View style={styles.half}><Text style={styles.label}>Exam date</Text><TextInput accessibilityLabel="Subject exam date" value={subjectDraft.examDate} onChangeText={value => setSubjectDraft(current => ({ ...current, examDate: value }))} placeholder="YYYY-MM-DD" placeholderTextColor={colors.muted} style={styles.input} editable={!saving}/></View></View>
          <Text style={styles.label}>Linked class / subject (optional)</Text>
          <View style={styles.chips}><Pressable onPress={() => setSubjectDraft(current => ({ ...current, courseId: "" }))} style={[styles.chip, !subjectDraft.courseId && styles.chipActive]}><Text style={[styles.chipText, !subjectDraft.courseId && styles.chipTextActive]}>No link</Text></Pressable>{courses.map(course => <Pressable key={course.id} onPress={() => setSubjectDraft(current => ({ ...current, courseId: course.id }))} style={[styles.chip, subjectDraft.courseId === course.id && styles.chipActive]}><Text style={[styles.chipText, subjectDraft.courseId === course.id && styles.chipTextActive]}>{course.courseCode} · {course.title}</Text></Pressable>)}</View>
          <View style={styles.row}><View style={styles.half}><Text style={styles.label}>Start time</Text><TextInput accessibilityLabel="Subject start time" value={subjectDraft.startsAt} onChangeText={value => setSubjectDraft(current => ({ ...current, startsAt: value }))} placeholder="09:00" placeholderTextColor={colors.muted} style={styles.input} editable={!saving}/></View><View style={styles.half}><Text style={styles.label}>End time</Text><TextInput accessibilityLabel="Subject end time" value={subjectDraft.endsAt} onChangeText={value => setSubjectDraft(current => ({ ...current, endsAt: value }))} placeholder="12:00" placeholderTextColor={colors.muted} style={styles.input} editable={!saving}/></View></View>
          <Text style={styles.label}>Venue (optional)</Text><TextInput accessibilityLabel="Exam venue" value={subjectDraft.venue} onChangeText={value => setSubjectDraft(current => ({ ...current, venue: value }))} placeholder="Room / building" placeholderTextColor={colors.muted} style={styles.input} editable={!saving}/>
          <View style={styles.row}><View style={styles.half}><Text style={styles.label}>Total marks</Text><TextInput accessibilityLabel="Total marks" keyboardType="decimal-pad" value={subjectDraft.totalMarks} onChangeText={value => setSubjectDraft(current => ({ ...current, totalMarks: value }))} style={styles.input} editable={!saving}/></View><View style={styles.half}><Text style={styles.label}>Passing marks</Text><TextInput accessibilityLabel="Passing marks" keyboardType="decimal-pad" value={subjectDraft.passingMarks} onChangeText={value => setSubjectDraft(current => ({ ...current, passingMarks: value }))} style={styles.input} editable={!saving}/></View></View>
          <Pressable accessibilityRole="button" disabled={saving || !selectedExam || !["draft", "registration_open"].includes(selectedExam.status)} onPress={addSubject} style={[styles.submit, (saving || !selectedExam || !["draft", "registration_open"].includes(selectedExam.status)) && styles.disabled]}><Text style={styles.submitText}>{saving ? "Saving…" : "Add exam subject"}</Text></Pressable>
          {!exams.some(item => item.status === "draft" || item.status === "registration_open") ? <Text style={styles.muted}>Create an examination first to add its subjects.</Text> : null}
        </View>

        <Text style={styles.sectionTitle}>Examination calendar · {exams.length}</Text>
        {exams.length ? exams.map(exam => {
          const rows = subjects.filter(subject => subject.examId === exam.id);
          const next = exam.status === "draft" ? "registration_open" : exam.status === "registration_open" ? "scheduled" : exam.status === "scheduled" ? "marks_entry" : exam.status === "marks_entry" ? "published" : null;
          const nextLabel = exam.status === "draft" ? "Open registration" : exam.status === "registration_open" ? "Close registration" : exam.status === "scheduled" ? "Start marks entry" : "Publish results";
          return <View key={exam.id} style={styles.examCard}>
            <View style={styles.examTop}><Text style={styles.examTitle}>{exam.title}</Text><Text style={styles.status}>{statusLabel(exam.status)}</Text></View>
            <Text style={styles.muted}>{exam.academicYear}{exam.term ? " · " + exam.term : ""}</Text>
            <Text style={styles.detail}>{new Date(exam.startsAt).toLocaleString()} – {new Date(exam.endsAt).toLocaleTimeString()}</Text>
            <Text style={styles.detail}>{rows.length} subjects · {countFor(exam.id, "registered")} registered · {countFor(exam.id, "approved")} approved</Text>
            {rows.map(subject => <View key={subject.id} style={styles.subjectRow}><View style={{ flex: 1 }}><Text style={styles.subjectTitle}>{subject.subjectCode} · {subject.title}</Text><Text style={styles.muted}>{subject.examDate} · {(subject.totalMarksHundredths / 100).toFixed(2)} marks · {subject.venue || "Venue pending"}</Text></View></View>)}
            {next ? <Pressable accessibilityRole="button" disabled={saving || (exam.status === "draft" && !rows.length)} onPress={() => transition(exam, next)} style={[styles.submit, (saving || (exam.status === "draft" && !rows.length)) && styles.disabled]}><Text style={styles.submitText}>{nextLabel}</Text></Pressable> : null}
            {exam.status === "draft" && !rows.length ? <Text style={styles.muted}>Add at least one subject before opening registration.</Text> : null}
            {exam.status === "published" ? <Text style={styles.muted}>Results are published. Student result viewing is available through their SecureID account.</Text> : null}
          </View>;
        }) : <View style={styles.empty}><Ionicons name="school-outline" size={28} color={colors.muted}/><Text style={styles.muted}>No examinations have been created yet.</Text></View>}
      </> : null}
    </ScrollView>
  </SafeAreaView>;
}
const styles = StyleSheet.create({
 safe:{flex:1,backgroundColor:colors.background},content:{padding:18,paddingBottom:42},back:{flexDirection:"row",alignItems:"center",gap:8,paddingVertical:8,marginBottom:18},backText:{color:colors.text,fontSize:13,fontWeight:"700"},
 eyebrow:{color:colors.accent,fontSize:10,fontWeight:"800",letterSpacing:1.4},title:{color:colors.text,fontSize:27,fontWeight:"900",marginTop:7},subtitle:{color:colors.muted,fontSize:13,lineHeight:19,marginTop:6,marginBottom:18},
 loading:{padding:28,alignItems:"center",gap:10},muted:{color:colors.muted,fontSize:11,lineHeight:17},form:{padding:14,borderRadius:16,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border,marginBottom:15},formTitle:{color:colors.text,fontSize:15,fontWeight:"900",marginBottom:8},label:{color:colors.muted,fontSize:10,fontWeight:"800",marginTop:9,marginBottom:4},input:{paddingHorizontal:12,paddingVertical:11,borderRadius:10,borderWidth:1,borderColor:colors.border,backgroundColor:colors.background,color:colors.text,fontSize:12},row:{flexDirection:"row",gap:9},half:{flex:1},chips:{flexDirection:"row",flexWrap:"wrap",gap:7,marginTop:4},chip:{paddingHorizontal:10,paddingVertical:8,borderRadius:9,borderWidth:1,borderColor:colors.border},chipActive:{backgroundColor:"#153444",borderColor:colors.accent},chipText:{color:colors.muted,fontSize:10,fontWeight:"700"},chipTextActive:{color:colors.accent},submit:{alignItems:"center",padding:13,borderRadius:11,backgroundColor:colors.accent,marginTop:13},submitText:{color:"#07111f",fontSize:11,fontWeight:"900"},disabled:{opacity:.45},sectionTitle:{color:colors.text,fontSize:17,fontWeight:"900",marginTop:8,marginBottom:10},examCard:{padding:14,borderRadius:15,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border,marginBottom:11},examTop:{flexDirection:"row",justifyContent:"space-between",alignItems:"center",gap:8},examTitle:{color:colors.text,fontSize:14,fontWeight:"900",flex:1},status:{color:colors.accent,fontSize:9,fontWeight:"900",textTransform:"uppercase"},detail:{color:colors.text,fontSize:10,marginTop:6},subjectRow:{paddingVertical:9,borderTopWidth:1,borderTopColor:colors.border,marginTop:8},subjectTitle:{color:colors.text,fontSize:11,fontWeight:"800"},empty:{alignItems:"center",padding:25,gap:9,backgroundColor:colors.surface,borderRadius:14,borderWidth:1,borderColor:colors.border},notice:{padding:15,borderRadius:14,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border},error:{color:"#ffaaaa",fontSize:12},retry:{color:colors.accent,fontWeight:"800",marginTop:9}
});
