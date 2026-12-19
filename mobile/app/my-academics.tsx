import { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { colors } from "../src/theme";
import { getInstitutionEnrollments, getInstitutionTimetable, listInstitutionMemberships, type InstitutionEnrollment, type InstitutionTimetableEntry } from "../src/api";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export default function StudentAcademicsScreen() {
  const [institutionId, setInstitutionId] = useState("");
  const [enrollments, setEnrollments] = useState<InstitutionEnrollment[]>([]);
  const [timetable, setTimetable] = useState<InstitutionTimetableEntry[]>([]);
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
      setInstitutionId(student.institutionId);
      const [enrolled, schedule] = await Promise.all([getInstitutionEnrollments(student.institutionId), getInstitutionTimetable(student.institutionId)]);
      setEnrollments(enrolled.filter(item => item.status === "enrolled"));
      setTimetable(schedule);
      setLoaded(true);
    } catch (e: any) { setError(e?.message || "Your academic workspace could not be loaded."); }
    finally { setBusy(false); setRefreshing(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const grouped = useMemo(() => DAYS.map((day, index) => ({ day, entries: timetable.filter(item => item.weekday === index).sort((a,b) => a.startsAt.localeCompare(b.startsAt)) })).filter(item => item.entries.length), [timetable]);
  const enrollmentCourseIds = useMemo(() => new Set(enrollments.map(item => item.courseId)), [enrollments]);
  const scheduleCourses = useMemo(() => new Set(timetable.map(item => item.courseId)), [timetable]);

  return <SafeAreaView style={styles.safe}>
    <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} tintColor={colors.accent}/>}>
      <Pressable onPress={() => router.back()} style={styles.back}><Ionicons name="arrow-back" size={20} color={colors.text}/><Text style={styles.backText}>Home</Text></Pressable>
      <Text style={styles.eyebrow}>SECUREID · STUDENT ACADEMICS</Text><Text style={styles.title}>My classes & timetable</Text>
      <Text style={styles.subtitle}>Your active course enrollments and the weekly class schedule shared by your institution.</Text>
      {busy ? <View style={styles.loading}><ActivityIndicator color={colors.accent}/><Text style={styles.muted}>Loading your academic details…</Text></View> : null}
      {!busy && error ? <View style={styles.notice}><Text style={styles.error}>{error}</Text><Pressable onPress={() => load()}><Text style={styles.retry}>Try again</Text></Pressable></View> : null}
      {!busy && loaded ? <>
        <View style={styles.metrics}>
          <View style={styles.metric}><Text style={styles.metricValue}>{enrollments.length}</Text><Text style={styles.metricLabel}>Active courses</Text></View>
          <View style={styles.metric}><Text style={styles.metricValue}>{timetable.length}</Text><Text style={styles.metricLabel}>Weekly classes</Text></View>
        </View>
        <Text style={styles.sectionTitle}>My enrolled courses</Text>
        {enrollments.length ? enrollments.map(item => <View key={item.id} style={styles.course}>
          <View style={styles.courseIcon}><Ionicons name="book-outline" size={19} color={colors.accent}/></View>
          <View style={{flex:1}}><Text style={styles.courseTitle}>{item.courseTitle}</Text><Text style={styles.meta}>{item.courseCode} · {item.sectionName || item.sectionCode || "Section not assigned"}</Text></View>
          <Ionicons name="checkmark-circle" size={18} color={colors.accent}/>
        </View>) : <View style={styles.empty}><Text style={styles.muted}>No active courses are linked to your student account yet. Ask your school administrator to enroll you.</Text></View>}
        <Text style={styles.sectionTitle}>Weekly timetable</Text>
        {grouped.length ? grouped.map(group => <View key={group.day} style={styles.dayCard}>
          <Text style={styles.dayTitle}>{group.day}</Text>
          {group.entries.map(item => <View key={item.id} style={styles.classRow}>
            <View style={styles.time}><Text style={styles.timeText}>{item.startsAt}</Text><View style={styles.timeLine}/><Text style={styles.timeEnd}>{item.endsAt}</Text></View>
            <View style={styles.classInfo}><Text style={styles.classTitle}>{item.courseTitle}</Text><Text style={styles.meta}>{item.courseCode}</Text><View style={styles.classMeta}>{item.room ? <Text style={styles.classMetaText}><Ionicons name="location-outline" size={12}/> {item.room}</Text> : null}{item.staffName ? <Text style={styles.classMetaText}><Ionicons name="person-outline" size={12}/> {item.staffName}</Text> : null}</View></View>
          </View>)}
        </View>) : <View style={styles.empty}><Ionicons name="calendar-outline" size={25} color={colors.muted}/><Text style={styles.muted}>Your school has not published a weekly timetable yet.</Text></View>}
        {enrollments.length && !scheduleCourses.size ? <Text style={styles.hint}>You are enrolled in {enrollmentCourseIds.size} course(s), but no class timings have been published yet.</Text> : null}
      </> : null}
    </ScrollView>
  </SafeAreaView>;
}
const styles=StyleSheet.create({
 safe:{flex:1,backgroundColor:colors.background},content:{padding:18,paddingBottom:42},back:{flexDirection:"row",alignItems:"center",gap:8,paddingVertical:8,marginBottom:18},backText:{color:colors.text,fontSize:13,fontWeight:"700"},eyebrow:{color:colors.accent,fontSize:10,fontWeight:"800",letterSpacing:1.4},title:{color:colors.text,fontSize:27,fontWeight:"900",marginTop:7},subtitle:{color:colors.muted,fontSize:13,lineHeight:19,marginTop:6,marginBottom:18},loading:{padding:28,alignItems:"center",gap:10},muted:{color:colors.muted,fontSize:11,lineHeight:17},metrics:{flexDirection:"row",gap:10,marginBottom:20},metric:{flex:1,padding:15,borderRadius:15,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border},metricValue:{color:colors.text,fontSize:25,fontWeight:"900"},metricLabel:{color:colors.muted,fontSize:10,marginTop:4},sectionTitle:{color:colors.text,fontSize:17,fontWeight:"900",marginTop:8,marginBottom:10},course:{flexDirection:"row",alignItems:"center",gap:11,padding:13,borderRadius:14,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border,marginBottom:8},courseIcon:{width:38,height:38,borderRadius:11,backgroundColor:"#153444",alignItems:"center",justifyContent:"center"},courseTitle:{color:colors.text,fontSize:12,fontWeight:"800"},meta:{color:colors.muted,fontSize:10,marginTop:4},dayCard:{padding:14,borderRadius:15,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border,marginBottom:10},dayTitle:{color:colors.accent,fontSize:13,fontWeight:"900",marginBottom:8},classRow:{flexDirection:"row",gap:13,paddingVertical:11,borderTopWidth:1,borderTopColor:colors.border},time:{width:55,alignItems:"center"},timeText:{color:colors.text,fontSize:11,fontWeight:"900"},timeLine:{height:12,width:1,backgroundColor:colors.border,marginVertical:3},timeEnd:{color:colors.muted,fontSize:9},classInfo:{flex:1},classTitle:{color:colors.text,fontSize:12,fontWeight:"800"},classMeta:{flexDirection:"row",flexWrap:"wrap",gap:12,marginTop:8},classMetaText:{color:colors.muted,fontSize:10},empty:{padding:18,borderRadius:14,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border,marginBottom:12},hint:{color:colors.muted,fontSize:10,lineHeight:16,marginTop:5},notice:{padding:15,borderRadius:14,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border},error:{color:"#ffaaaa",fontSize:12},retry:{color:colors.accent,fontWeight:"800",marginTop:9}
});
