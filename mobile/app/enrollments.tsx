import { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { colors } from "../src/theme";
import { createInstitutionEnrollment, getInstitutionCourses, getInstitutionEnrollments, getInstitutionSections, getInstitutionStudents, listInstitutionMemberships, type InstitutionCourse, type InstitutionEnrollment, type InstitutionSection, type InstitutionStudent } from "../src/api";
export default function CourseEnrollmentScreen(){
 const [institutionId,setInstitutionId]=useState("");
 const [courses,setCourses]=useState<InstitutionCourse[]>([]);
 const [students,setStudents]=useState<InstitutionStudent[]>([]);
 const [sections,setSections]=useState<InstitutionSection[]>([]);
 const [enrollments,setEnrollments]=useState<InstitutionEnrollment[]>([]);
 const [courseId,setCourseId]=useState("");
 const [studentId,setStudentId]=useState("");
 const [sectionId,setSectionId]=useState("");
 const [busy,setBusy]=useState(true);
 const [refreshing,setRefreshing]=useState(false);
 const [saving,setSaving]=useState(false);
 const [error,setError]=useState("");
 const load=useCallback(async(quiet=false)=>{
  quiet?setRefreshing(true):setBusy(true);setError("");
  try{
   const m=await listInstitutionMemberships();
   const admin=(m.memberships||[]).find(x=>x.status==="active"&&x.role==="institution_admin");
   if(!admin)throw new Error("An active institution administrator membership is required.");
   setInstitutionId(admin.institutionId);
   const [c,s,sec,e]=await Promise.all([getInstitutionCourses(admin.institutionId),getInstitutionStudents(admin.institutionId),getInstitutionSections(admin.institutionId),getInstitutionEnrollments(admin.institutionId)]);
   setCourses(c);setStudents(s.filter(x=>x.membershipStatus==="active"&&x.status==="active"));setSections(sec.filter(x=>x.status==="active"));setEnrollments(e.filter(x=>x.status==="enrolled"));
   setCourseId(old=>c.some(x=>x.id===old)?old:(c[0]?.id||""));
  }catch(err:any){setError(err?.message||"Course enrollment could not be loaded.");}
  finally{setBusy(false);setRefreshing(false);}
 },[]);
 useEffect(()=>{void load();},[load]);
 const courseSections=useMemo(()=>sections.filter(x=>x.courseId===courseId),[sections,courseId]);
 const existing=useMemo(()=>new Set(enrollments.filter(x=>x.courseId===courseId).map(x=>x.studentUserId)),[enrollments,courseId]);
 const availableStudents=students.filter(x=>!existing.has(x.userId));
 const enroll=async()=>{
  if(!courseId||!studentId){Alert.alert("Select student and course","Choose both a course and an active student.");return;}
  setSaving(true);
  try{await createInstitutionEnrollment(institutionId,courseId,studentId,sectionId||undefined);Alert.alert("Enrollment saved","The student has been enrolled in the selected course.");setStudentId("");setSectionId("");await load(true);}
  catch(e:any){Alert.alert("Enrollment failed",e?.message||"Please try again.");}
  finally{setSaving(false);}
 };
 return <SafeAreaView style={styles.safe}>
  <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={()=>load(true)} tintColor={colors.accent}/>}>
   <Pressable onPress={()=>router.back()} style={styles.back}><Ionicons name="arrow-back" size={20} color={colors.text}/><Text style={styles.backText}>School workspace</Text></Pressable>
   <Text style={styles.eyebrow}>SECUREID · ACADEMICS</Text><Text style={styles.title}>Course enrollment</Text><Text style={styles.subtitle}>Assign active school students to an existing class or course. Enrollment is validated by the server.</Text>
   {busy?<View style={styles.loading}><ActivityIndicator color={colors.accent}/><Text style={styles.muted}>Loading courses and students…</Text></View>:null}
   {!busy&&error?<View style={styles.notice}><Text style={styles.error}>{error}</Text><Pressable onPress={()=>load()}><Text style={styles.retry}>Try again</Text></Pressable></View>:null}
   {!busy&&!error?<>
    <Text style={styles.label}>1. Select course</Text>
    <View style={styles.options}>{courses.map(x=><Pressable key={x.id} onPress={()=>{setCourseId(x.id);setSectionId("");setStudentId("");}} style={[styles.option,courseId===x.id&&styles.optionActive]}><Text style={[styles.optionTitle,courseId===x.id&&styles.optionTitleActive]}>{x.title}</Text><Text style={styles.optionSub}>{x.courseCode} · {x.academicYear}</Text></Pressable>)}</View>
    <Text style={styles.label}>2. Select active student</Text>
    <View style={styles.options}>{availableStudents.map(x=><Pressable key={x.userId} onPress={()=>setStudentId(x.userId)} style={[styles.option,studentId===x.userId&&styles.optionActive]}><Text style={[styles.optionTitle,studentId===x.userId&&styles.optionTitleActive]}>{x.email}</Text><Text style={styles.optionSub}>{[x.studentNumber,x.program,x.academicYear].filter(Boolean).join(" · ")||"Active student"}</Text></Pressable>)}</View>
    {courseSections.length?<><Text style={styles.label}>3. Select section (optional)</Text><View style={styles.options}><Pressable onPress={()=>setSectionId("")} style={[styles.option,!sectionId&&styles.optionActive]}><Text style={styles.optionTitle}>No section</Text></Pressable>{courseSections.map(x=><Pressable key={x.id} onPress={()=>setSectionId(x.id)} style={[styles.option,sectionId===x.id&&styles.optionActive]}><Text style={styles.optionTitle}>{x.sectionName}</Text><Text style={styles.optionSub}>{x.sectionCode} · {x.enrolledCount}{x.capacity?"/"+x.capacity:""} seats</Text></Pressable>)}</View></>:null}
    {!courses.length?<Text style={styles.muted}>Create a course before enrolling students.</Text>:!students.length?<Text style={styles.muted}>No active students are available yet. Approve an admission request or register a student first.</Text>:!availableStudents.length?<Text style={styles.muted}>All active students are already enrolled in this course.</Text>:null}
    <Pressable disabled={saving||!courseId||!studentId} onPress={enroll} style={[styles.submit,(saving||!courseId||!studentId)&&styles.disabled]}><Text style={styles.submitText}>{saving?"Saving enrollment…":"Enroll student"}</Text></Pressable>
    <Text style={styles.count}>{enrollments.length} active course enrollments</Text>
   </>:null}
   <Text style={styles.footnote}>Duplicate enrollment, cross-institution assignment and inactive student membership are rejected by the existing server rules.</Text>
  </ScrollView>
 </SafeAreaView>;
}
const styles=StyleSheet.create({safe:{flex:1,backgroundColor:colors.background},content:{padding:18,paddingBottom:40},back:{flexDirection:"row",alignItems:"center",gap:8,paddingVertical:8,marginBottom:18},backText:{color:colors.text,fontSize:13,fontWeight:"700"},eyebrow:{color:colors.accent,fontSize:10,fontWeight:"800",letterSpacing:1.4},title:{color:colors.text,fontSize:27,fontWeight:"900",marginTop:7},subtitle:{color:colors.muted,fontSize:13,lineHeight:19,marginTop:6},loading:{padding:26,alignItems:"center",gap:10},muted:{color:colors.muted,fontSize:12,lineHeight:18,marginTop:10},label:{color:colors.text,fontSize:12,fontWeight:"800",marginTop:18,marginBottom:9},options:{flexDirection:"row",flexWrap:"wrap",gap:8},option:{minWidth:"46%",flexGrow:1,padding:12,borderRadius:12,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border},optionActive:{borderColor:colors.accent,backgroundColor:"#153444"},optionTitle:{color:colors.text,fontSize:12,fontWeight:"800"},optionTitleActive:{color:colors.accent},optionSub:{color:colors.muted,fontSize:10,marginTop:4},submit:{alignItems:"center",padding:14,borderRadius:12,backgroundColor:"#164b3c",marginTop:22},submitText:{color:"#9ce8ca",fontSize:12,fontWeight:"800"},disabled:{opacity:.45},count:{color:colors.accent,fontSize:11,fontWeight:"800",marginTop:14},notice:{padding:15,borderRadius:14,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border},error:{color:"#ffaaaa",fontSize:12},retry:{color:colors.accent,fontWeight:"800",marginTop:9},footnote:{color:colors.muted,fontSize:10,lineHeight:16,marginTop:18}});
