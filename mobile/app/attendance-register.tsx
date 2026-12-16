import { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { colors } from "../src/theme";
import { isValidAttendanceDate } from "../src/attendance-date.mjs";
import { getInstitutionCourses, getInstitutionCourseAttendance, getInstitutionEnrollments, listInstitutionMemberships, saveInstitutionCourseAttendance, type InstitutionCourse, type InstitutionEnrollment, type StudentAttendanceRow } from "../src/api";

type Mark = StudentAttendanceRow["status"];
const options: Mark[] = ["present", "absent", "late", "excused"];
const today = () => { const d = new Date(); return [d.getFullYear(), String(d.getMonth()+1).padStart(2,"0"), String(d.getDate()).padStart(2,"0")].join("-"); };
export default function StudentAttendanceRegisterScreen() {
 const [institutionId,setInstitutionId]=useState("");
 const [courses,setCourses]=useState<InstitutionCourse[]>([]);
 const [enrollments,setEnrollments]=useState<InstitutionEnrollment[]>([]);
 const [selectedCourse,setSelectedCourse]=useState("");
 const [date,setDate]=useState(today());
 const [saved,setSaved]=useState<Record<string,Mark>>({});
 const [draft,setDraft]=useState<Record<string,Mark>>({});
 const [busy,setBusy]=useState(true);
 const [refreshing,setRefreshing]=useState(false);
 const [saving,setSaving]=useState("");
 const [error,setError]=useState("");
 const load=useCallback(async(quiet=false)=>{
  quiet?setRefreshing(true):setBusy(true);setError("");
  try{
   const membership=await listInstitutionMemberships();
   const admin=(membership.memberships||[]).find(x=>x.status==="active"&&x.role==="institution_admin");
   if(!admin)throw new Error("An active institution administrator membership is required.");
   setInstitutionId(admin.institutionId);
   const [courseRows,enrollmentRows]=await Promise.all([getInstitutionCourses(admin.institutionId),getInstitutionEnrollments(admin.institutionId)]);
   setCourses(courseRows);setEnrollments(enrollmentRows.filter(x=>x.status==="enrolled"));
   setSelectedCourse(current=>courseRows.some(x=>x.id===current)?current:(courseRows[0]?.id||""));
  }catch(e:any){setError(e?.message||"Student attendance could not be loaded.");}
  finally{setBusy(false);setRefreshing(false);}
 },[]);
 useEffect(()=>{void load();},[load]);
 const roster=useMemo(()=>enrollments.filter(x=>x.courseId===selectedCourse),[enrollments,selectedCourse]);
 const loadMarks=useCallback(async()=>{
  if(!institutionId||!selectedCourse||!/^20\d{2}-\d{2}-\d{2}$/.test(date))return;
  try{
   const rows=await getInstitutionCourseAttendance(institutionId,selectedCourse);
   const next:Record<string,Mark>={};rows.filter(x=>x.date===date).forEach(x=>{next[x.studentUserId]=x.status;});
   setSaved(next);setDraft(next);
  }catch(e:any){setError(e?.message||"Attendance records could not be loaded.");}
 },[institutionId,selectedCourse,date]);
 useEffect(()=>{void loadMarks();},[loadMarks]);
 const mark=async(student:InstitutionEnrollment)=>{
  const status=draft[student.studentUserId];if(!status)return;
  if(!/^20\d{2}-\d{2}-\d{2}$/.test(date)){Alert.alert("Invalid date","Enter the date in YYYY-MM-DD format.");return;}
  setSaving(student.studentUserId);
  try{
   await saveInstitutionCourseAttendance(institutionId,selectedCourse,student.studentUserId,date,status);
   setSaved(prev=>({...prev,[student.studentUserId]:status}));
  }catch(e:any){Alert.alert("Attendance not saved",e?.message||"Please try again.");}
  finally{setSaving("");}
 };
 return <SafeAreaView style={styles.safe}>
  <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={()=>load(true)} tintColor={colors.accent}/>}>
   <Pressable onPress={()=>router.back()} style={styles.back}><Ionicons name="arrow-back" size={20} color={colors.text}/><Text style={styles.backText}>School workspace</Text></Pressable>
   <Text style={styles.eyebrow}>SECUREID · ACADEMICS</Text><Text style={styles.title}>Student attendance</Text><Text style={styles.subtitle}>Record attendance only for students actively enrolled in the selected course.</Text>
   {busy?<View style={styles.loading}><ActivityIndicator color={colors.accent}/><Text style={styles.muted}>Loading courses and enrolled students…</Text></View>:null}
   {!busy&&error?<View style={styles.notice}><Text style={styles.error}>{error}</Text><Pressable onPress={()=>load()}><Text style={styles.retry}>Try again</Text></Pressable></View>:null}
   {!busy&&!error?<>
    <Text style={styles.label}>Course / class</Text>
    <View style={styles.courseList}>{courses.map(c=><Pressable key={c.id} onPress={()=>setSelectedCourse(c.id)} style={[styles.course,selectedCourse===c.id&&styles.courseActive]}><Text style={[styles.courseText,selectedCourse===c.id&&styles.courseTextActive]}>{c.title}</Text><Text style={styles.courseSub}>{c.courseCode} · {c.academicYear}</Text></Pressable>)}</View>
    <Text style={styles.label}>Attendance date (YYYY-MM-DD)</Text><TextInput value={date} onChangeText={setDate} autoCapitalize="none" placeholder="2026-12-16" placeholderTextColor={colors.muted} style={styles.dateInput}/>
    <View style={styles.rosterHead}><Text style={styles.label}>Enrolled students</Text><Text style={styles.count}>{roster.length} students</Text></View>
    {!courses.length?<Text style={styles.muted}>Create a class/course before marking attendance.</Text>:!roster.length?<View style={styles.empty}><Ionicons name="people-outline" size={26} color={colors.muted}/><Text style={styles.emptyTitle}>No enrolled students</Text><Text style={styles.muted}>Enroll students in this course before taking attendance.</Text></View>:roster.map(student=>{
     const current=draft[student.studentUserId]||"";
     const isSaved=saved[student.studentUserId]===current&&!!current;
     return <View key={student.studentUserId} style={styles.student}>
      <View style={styles.studentHead}><View style={{flex:1}}><Text style={styles.studentEmail}>{student.studentEmail}</Text><Text style={styles.studentMeta}>{student.sectionName||student.sectionCode||"Enrolled student"}</Text></View><Text style={[styles.saved,isSaved?styles.savedYes:styles.savedNo]}>{isSaved?"Saved":"Not saved"}</Text></View>
      <View style={styles.statusRow}>{options.map(option=><Pressable key={option} onPress={()=>setDraft(prev=>({...prev,[student.studentUserId]:option}))} style={[styles.statusButton,current===option&&styles.statusActive]}><Text style={[styles.statusText,current===option&&styles.statusTextActive]}>{option[0].toUpperCase()+option.slice(1)}</Text></Pressable>)}</View>
      <Pressable disabled={!current||isSaved||!!saving} onPress={()=>mark(student)} style={[styles.saveButton,(!current||isSaved||!!saving)&&styles.disabled]}><Text style={styles.saveText}>{saving===student.studentUserId?"Saving…":isSaved?"Attendance saved":"Save attendance"}</Text></Pressable>
     </View>;
    })}
   </>:null}
   <Text style={styles.footnote}>Each saved record is institution-scoped and tied to an active course enrollment. Changes are recorded by the existing server audit trail.</Text>
  </ScrollView>
 </SafeAreaView>;
}
const styles=StyleSheet.create({
 safe:{flex:1,backgroundColor:colors.background},content:{padding:18,paddingBottom:40},back:{flexDirection:"row",alignItems:"center",gap:8,paddingVertical:8,marginBottom:18},backText:{color:colors.text,fontSize:13,fontWeight:"700"},eyebrow:{color:colors.accent,fontSize:10,fontWeight:"800",letterSpacing:1.4},title:{color:colors.text,fontSize:27,fontWeight:"900",marginTop:7},subtitle:{color:colors.muted,fontSize:13,lineHeight:19,marginTop:6},loading:{padding:26,alignItems:"center",gap:10},muted:{color:colors.muted,fontSize:12,lineHeight:18},label:{color:colors.text,fontSize:12,fontWeight:"800",marginTop:18,marginBottom:9},courseList:{flexDirection:"row",flexWrap:"wrap",gap:8},course:{padding:11,borderRadius:12,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border,minWidth:"46%",flexGrow:1},courseActive:{borderColor:colors.accent,backgroundColor:"#153444"},courseText:{color:colors.text,fontSize:12,fontWeight:"800"},courseTextActive:{color:colors.accent},courseSub:{color:colors.muted,fontSize:10,marginTop:4},dateInput:{color:colors.text,padding:12,borderRadius:11,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border,fontSize:13},rosterHead:{flexDirection:"row",alignItems:"center",justifyContent:"space-between"},count:{color:colors.accent,fontSize:11,fontWeight:"800"},student:{padding:13,borderRadius:15,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border,marginBottom:10},studentHead:{flexDirection:"row",alignItems:"center",gap:8},studentEmail:{color:colors.text,fontSize:12,fontWeight:"800"},studentMeta:{color:colors.muted,fontSize:10,marginTop:4},saved:{fontSize:9,fontWeight:"800"},savedYes:{color:"#5bd5a7"},savedNo:{color:"#e9c87f"},statusRow:{flexDirection:"row",gap:6,marginTop:12},statusButton:{flex:1,alignItems:"center",paddingVertical:9,borderRadius:9,backgroundColor:"#252d35"},statusActive:{backgroundColor:"#164536",borderWidth:1,borderColor:"#3ebd91"},statusText:{color:colors.muted,fontSize:9,fontWeight:"700"},statusTextActive:{color:"#9ce8ca"},saveButton:{alignItems:"center",paddingVertical:10,borderRadius:9,backgroundColor:"#164b3c",marginTop:10},saveText:{color:"#9ce8ca",fontSize:11,fontWeight:"800"},disabled:{opacity:.45},empty:{alignItems:"center",padding:24,gap:8,backgroundColor:colors.surface,borderRadius:14,borderWidth:1,borderColor:colors.border},emptyTitle:{color:colors.text,fontSize:14,fontWeight:"800"},notice:{padding:15,borderRadius:14,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border},error:{color:"#ffaaaa",fontSize:12},retry:{color:colors.accent,fontWeight:"800",marginTop:9},footnote:{color:colors.muted,fontSize:10,lineHeight:16,marginTop:18}
});
