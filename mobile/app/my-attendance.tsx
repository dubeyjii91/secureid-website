import { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { colors } from "../src/theme";
import { getInstitutionCourseAttendance, getInstitutionEnrollments, listInstitutionMemberships, type InstitutionEnrollment, type StudentAttendanceRow } from "../src/api";

type CourseAttendance = { course: InstitutionEnrollment; rows: StudentAttendanceRow[] };
const statusLabel = (status: StudentAttendanceRow["status"]) => status === "late" ? "Late" : status === "excused" ? "Excused" : status === "present" ? "Present" : "Absent";
export default function StudentAttendanceScreen() {
  const [courses, setCourses] = useState<CourseAttendance[]>([]);
  const [busy, setBusy] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async (quiet = false) => {
    quiet ? setRefreshing(true) : setBusy(true);
    setError("");
    try {
      const memberships = await listInstitutionMemberships();
      const student = (memberships.memberships || []).find(item => item.status === "active" && item.role === "student");
      if (!student) throw new Error("No active student membership was found. Join your school using its SecureID invitation.");
      const enrollments = (await getInstitutionEnrollments(student.institutionId)).filter(item => item.status === "enrolled");
      const results = await Promise.all(enrollments.map(async course => ({ course, rows: await getInstitutionCourseAttendance(student.institutionId, course.courseId) })));
      setCourses(results); setLoaded(true);
    } catch (e: any) { setError(e?.message || "Your attendance history could not be loaded."); }
    finally { setBusy(false); setRefreshing(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const totals = useMemo(() => courses.reduce((sum, item) => {
    for (const row of item.rows) { sum.total++; if (row.status === "present" || row.status === "late") sum.attended++; if (row.status === "absent") sum.absent++; if (row.status === "excused") sum.excused++; }
    return sum;
  }, { total: 0, attended: 0, absent: 0, excused: 0 }), [courses]);
  const rate = totals.total ? Math.round(totals.attended / totals.total * 100) : 0;

  return <SafeAreaView style={styles.safe}>
    <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} tintColor={colors.accent}/>}>
      <Pressable onPress={() => router.back()} style={styles.back}><Ionicons name="arrow-back" size={20} color={colors.text}/><Text style={styles.backText}>Home</Text></Pressable>
      <Text style={styles.eyebrow}>SECUREID · STUDENT ACADEMICS</Text><Text style={styles.title}>My attendance</Text>
      <Text style={styles.subtitle}>Review attendance marked by your institution for your actively enrolled courses.</Text>
      {busy ? <View style={styles.loading}><ActivityIndicator color={colors.accent}/><Text style={styles.muted}>Loading attendance records…</Text></View> : null}
      {!busy && error ? <View style={styles.notice}><Text style={styles.error}>{error}</Text><Pressable onPress={() => load()}><Text style={styles.retry}>Try again</Text></Pressable></View> : null}
      {!busy && loaded ? <>
        <View style={styles.rateCard}><View style={styles.rateCopy}><Text style={styles.rateLabel}>Overall attendance</Text><Text style={styles.rateValue}>{totals.total ? rate + "%" : "—"}</Text><Text style={styles.muted}>{totals.attended} attended out of {totals.total} recorded classes</Text></View><View style={styles.progress}><View style={[styles.progressFill,{width: rate + "%"}]}/></View></View>
        <View style={styles.metrics}>
          <View style={styles.metric}><Text style={styles.metricValue}>{totals.attended}</Text><Text style={styles.metricLabel}>Present / late</Text></View>
          <View style={styles.metric}><Text style={styles.metricValue}>{totals.absent}</Text><Text style={styles.metricLabel}>Absent</Text></View>
          <View style={styles.metric}><Text style={styles.metricValue}>{totals.excused}</Text><Text style={styles.metricLabel}>Excused</Text></View>
        </View>
        <Text style={styles.sectionTitle}>Course-wise attendance</Text>
        {courses.length ? courses.map(({course,rows}) => {
          const attended = rows.filter(row => row.status === "present" || row.status === "late").length;
          const percent = rows.length ? Math.round(attended / rows.length * 100) : 0;
          return <View key={course.id} style={styles.courseCard}>
            <View style={styles.courseTop}><View style={{flex:1}}><Text style={styles.courseTitle}>{course.courseTitle}</Text><Text style={styles.meta}>{course.courseCode} · {course.sectionName || course.sectionCode || "Section not assigned"}</Text></View><Text style={styles.percent}>{rows.length ? percent + "%" : "—"}</Text></View>
            <View style={styles.progress}><View style={[styles.progressFill,{width: percent + "%"}]}/></View>
            <Text style={styles.meta}>{attended} attended · {rows.filter(row => row.status === "absent").length} absent · {rows.length} records</Text>
            {rows.length ? <View style={styles.history}>{rows.slice(0,12).map((row,index) => <View key={row.date + index} style={styles.historyRow}><Text style={styles.date}>{row.date}</Text><Text style={[styles.status,statusStyle(row.status)]}>{statusLabel(row.status)}</Text></View>)}</View> : <Text style={styles.muted}>No attendance has been marked for this course yet.</Text>}
            {rows.length > 12 ? <Text style={styles.muted}>Showing the latest 12 of {rows.length} records.</Text> : null}
          </View>;
        }) : <View style={styles.empty}><Ionicons name="school-outline" size={26} color={colors.muted}/><Text style={styles.muted}>No active course enrollments found yet.</Text></View>}
        <Text style={styles.footnote}>Attendance figures reflect records currently published by your institution. Contact your school if a record needs correction.</Text>
      </> : null}
    </ScrollView>
  </SafeAreaView>;
}
function statusStyle(status: StudentAttendanceRow["status"]) {
  if (status === "present") return styles.present;
  if (status === "late") return styles.late;
  if (status === "excused") return styles.excused;
  return styles.absent;
}
const styles=StyleSheet.create({
 safe:{flex:1,backgroundColor:colors.background},content:{padding:18,paddingBottom:42},back:{flexDirection:"row",alignItems:"center",gap:8,paddingVertical:8,marginBottom:18},backText:{color:colors.text,fontSize:13,fontWeight:"700"},eyebrow:{color:colors.accent,fontSize:10,fontWeight:"800",letterSpacing:1.4},title:{color:colors.text,fontSize:27,fontWeight:"900",marginTop:7},subtitle:{color:colors.muted,fontSize:13,lineHeight:19,marginTop:6,marginBottom:18},loading:{padding:28,alignItems:"center",gap:10},muted:{color:colors.muted,fontSize:10,lineHeight:16},rateCard:{padding:16,borderRadius:16,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border,marginBottom:10},rateCopy:{marginBottom:13},rateLabel:{color:colors.muted,fontSize:11,fontWeight:"700"},rateValue:{color:colors.text,fontSize:32,fontWeight:"900",marginVertical:4},progress:{height:7,borderRadius:5,backgroundColor:colors.border,overflow:"hidden"},progressFill:{height:7,borderRadius:5,backgroundColor:colors.accent},metrics:{flexDirection:"row",gap:8,marginBottom:18},metric:{flex:1,padding:12,borderRadius:13,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border},metricValue:{color:colors.text,fontSize:20,fontWeight:"900"},metricLabel:{color:colors.muted,fontSize:9,marginTop:4},sectionTitle:{color:colors.text,fontSize:17,fontWeight:"900",marginTop:5,marginBottom:10},courseCard:{padding:14,borderRadius:15,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border,marginBottom:10},courseTop:{flexDirection:"row",alignItems:"center",gap:10,marginBottom:10},courseTitle:{color:colors.text,fontSize:13,fontWeight:"900"},meta:{color:colors.muted,fontSize:10,marginTop:5},percent:{color:colors.accent,fontSize:19,fontWeight:"900"},history:{marginTop:10},historyRow:{flexDirection:"row",justifyContent:"space-between",paddingVertical:8,borderTopWidth:1,borderTopColor:colors.border},date:{color:colors.text,fontSize:10},status:{fontSize:10,fontWeight:"800"},present:{color:colors.accent},late:{color:"#e7bd69"},excused:{color:"#9aaed0"},absent:{color:"#f18b8b"},empty:{padding:20,borderRadius:14,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border,alignItems:"center",gap:8},footnote:{color:colors.muted,fontSize:10,lineHeight:16,marginTop:10},notice:{padding:15,borderRadius:14,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border},error:{color:"#ffaaaa",fontSize:12},retry:{color:colors.accent,fontWeight:"800",marginTop:9}
});
