import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Linking, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { colors } from "../src/theme";
import { getInstitutionScholarshipWorkspace, listDocuments, listInstitutionMemberships, applyForInstitutionScholarship, publishInstitutionScholarship, reviewInstitutionScholarship, withdrawInstitutionScholarship, type InstitutionMembership, type ScholarshipApplication, type ScholarshipProgram, type DocumentRecord } from "../src/api";

const year = new Date().getFullYear();
const money = (value:number) => new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR",maximumFractionDigits:0}).format((value||0)/100);

export default function ScholarshipsScreen(){
  const [memberships,setMemberships]=useState<InstitutionMembership[]>([]);
  const [institutionId,setInstitutionId]=useState("");
  const [role,setRole]=useState("");
  const [programs,setPrograms]=useState<ScholarshipProgram[]>([]);
  const [applications,setApplications]=useState<ScholarshipApplication[]>([]);
  const [documents,setDocuments]=useState<DocumentRecord[]>([]);
  const [programId,setProgramId]=useState("");
  const [academicYear,setAcademicYear]=useState(year+"-"+(year+1));
  const [studentNote,setStudentNote]=useState("");
  const [documentIds,setDocumentIds]=useState<string[]>([]);
  const [consent,setConsent]=useState(false);
  const [draft,setDraft]=useState({title:"",description:"",eligibility:"",awardAmount:"",deadline:""});
  const [notes,setNotes]=useState<Record<string,string>>({});
  const [loading,setLoading]=useState(true);
  const [refreshing,setRefreshing]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [message,setMessage]=useState("");

  const load=useCallback(async(quiet=false,selected=institutionId)=>{
    if(quiet)setRefreshing(true);else setLoading(true);setError("");
    try{
      const result=await listInstitutionMemberships();
      const active=(result.memberships||[]).filter(x=>x.status==="active"&&["student","reviewer","read_only","institution_admin"].includes(x.role));
      setMemberships(active);
      const chosen=active.find(x=>x.institutionId===selected)||active[0];
      if(chosen){setInstitutionId(chosen.institutionId);const workspace=await getInstitutionScholarshipWorkspace(chosen.institutionId);setRole(workspace.membershipRole);setPrograms(workspace.programs||[]);setApplications(workspace.applications||[]);if(workspace.membershipRole==="student"){try{const docs=await listDocuments();setDocuments(docs.documents||[]);}catch{setDocuments([]);}}else setDocuments([]);}
      else{setInstitutionId("");setRole("");setPrograms([]);setApplications([]);}
    }catch(e:any){setError(e?.message||"Scholarship workspace could not be loaded.");}
    finally{setLoading(false);setRefreshing(false);}
  },[institutionId]);
  useEffect(()=>{void load(false,"");},[]);

  async function act(fn:()=>Promise<any>,success:string){setBusy(true);setError("");setMessage("");try{await fn();setMessage(success);await load(true,institutionId);}catch(e:any){setError(e?.message||"Scholarship action failed.");}finally{setBusy(false);}}
  async function submit(){if(!programId||!consent){setError("Choose a scholarship and confirm the application consent.");return;}await act(()=>applyForInstitutionScholarship(programId,{academicYear,studentNote,documentIds,consent:true}),"Application sent to your institution.");setProgramId("");setStudentNote("");setDocumentIds([]);setConsent(false);}
  async function createProgram(){if(draft.title.trim().length<3||draft.description.trim().length<20||draft.eligibility.trim().length<10||!draft.deadline){setError("Complete the title, description, eligibility rules and deadline.");return;}await act(()=>publishInstitutionScholarship(institutionId,draft),"Scholarship program published.");setDraft({title:"",description:"",eligibility:"",awardAmount:"",deadline:""});}
  const student=role==="student",admin=role==="institution_admin",reviewer=admin||role==="reviewer";
  const toggleDoc=(id:string)=>setDocumentIds(items=>items.includes(id)?items.filter(x=>x!==id):items.length>=10?items:[...items,id]);

  return <SafeAreaView style={styles.safe}><ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={()=>load(true)} tintColor={colors.accent}/>}>
    <Pressable style={styles.back} onPress={()=>router.back()}><Ionicons name="arrow-back" size={20} color={colors.text}/><Text style={styles.backText}>Back</Text></Pressable>
    <Text style={styles.eyebrow}>SECUREID · STUDENT SERVICES</Text><Text style={styles.title}>Scholarships</Text><Text style={styles.subtitle}>Explore official schemes and track institution-funded applications.</Text>
    <View style={styles.card}><Text style={styles.sectionTitle}>Official scholarship portals</Text><Text style={styles.muted}>SecureID helps you prepare. Government eligibility, deadlines and submissions must be confirmed on the official portal.</Text>
      {[["National Scholarship Portal","https://scholarships.gov.in/"],["Bihar Post-Matric Scholarship","https://pmsonline.bihar.gov.in/"],["Jharkhand e-Kalyan","https://ekalyan.cgg.gov.in/"]].map(([label,url])=><Pressable key={url} onPress={()=>Linking.openURL(url)} style={styles.link}><Ionicons name="open-outline" size={17} color={colors.accent}/><Text style={styles.linkText}>{label}</Text></Pressable>)}
    </View>
    {memberships.length>1?<View style={styles.card}><Text style={styles.sectionTitle}>Institution</Text><View style={styles.chips}>{memberships.map(item=><Pressable key={item.institutionId} onPress={()=>{setInstitutionId(item.institutionId);void load(false,item.institutionId);}} style={[styles.chip,institutionId===item.institutionId&&styles.chipOn]}><Text style={[styles.chipText,institutionId===item.institutionId&&styles.chipTextOn]}>{item.institutionName}</Text></Pressable>)}</View></View>:null}
    {error?<Text accessibilityRole="alert" style={styles.error}>{error}</Text>:null}{message?<Text accessibilityRole="alert" style={styles.message}>{message}</Text>:null}
    {loading?<View style={styles.loading}><ActivityIndicator color={colors.accent}/><Text style={styles.muted}>Loading scholarship workspace…</Text></View>:null}
    {!loading&&!memberships.length?<View style={styles.empty}><Text style={styles.sectionTitle}>No active institution connection</Text><Text style={styles.muted}>Government portal links remain available. Connect an institution account to use institution scholarships.</Text></View>:null}
    {!loading&&admin?<View style={styles.card}><Text style={styles.sectionTitle}>Publish an institution scholarship</Text>
      <TextInput style={styles.input} placeholder="Program title" placeholderTextColor={colors.muted} value={draft.title} onChangeText={title=>setDraft(x=>({...x,title}))} maxLength={100}/>
      <TextInput style={[styles.input,styles.multiline]} placeholder="Description" placeholderTextColor={colors.muted} value={draft.description} onChangeText={description=>setDraft(x=>({...x,description}))} multiline maxLength={2000}/>
      <TextInput style={[styles.input,styles.multiline]} placeholder="Eligibility conditions" placeholderTextColor={colors.muted} value={draft.eligibility} onChangeText={eligibility=>setDraft(x=>({...x,eligibility}))} multiline maxLength={1000}/>
      <TextInput style={styles.input} placeholder="Award amount in INR" placeholderTextColor={colors.muted} value={draft.awardAmount} onChangeText={awardAmount=>setDraft(x=>({...x,awardAmount}))} keyboardType="decimal-pad"/>
      <TextInput style={styles.input} placeholder="Deadline YYYY-MM-DD" placeholderTextColor={colors.muted} value={draft.deadline} onChangeText={deadline=>setDraft(x=>({...x,deadline}))} maxLength={10}/>
      <Pressable disabled={busy} onPress={createProgram} style={styles.primary}><Text style={styles.primaryText}>{busy?"Saving…":"Publish program"}</Text></Pressable>
    </View>:null}
    {!loading&&student?<View style={styles.card}><Text style={styles.sectionTitle}>Apply to an institution program</Text>
      {programs.filter(p=>p.status==="active").map(item=><Pressable key={item.id} onPress={()=>setProgramId(item.id)} style={[styles.program,programId===item.id&&styles.programOn]}><Text style={styles.programTitle}>{item.title}</Text><Text style={styles.muted}>{money(item.awardAmountPaise)} · Deadline {item.deadline}</Text><Text style={styles.muted}>{item.eligibility}</Text></Pressable>)}
      {!programs.filter(p=>p.status==="active").length?<Text style={styles.muted}>No open institution scholarship programs.</Text>:null}
      <TextInput style={styles.input} value={academicYear} onChangeText={setAcademicYear} placeholder="Academic year" placeholderTextColor={colors.muted}/>
      <TextInput style={[styles.input,styles.multiline]} value={studentNote} onChangeText={setStudentNote} placeholder="Application note (optional)" placeholderTextColor={colors.muted} multiline maxLength={1000}/>
      <Text style={styles.label}>Optional supporting Vault documents (up to 10)</Text><View style={styles.chips}>{documents.map(doc=><Pressable key={doc.id} onPress={()=>toggleDoc(doc.id)} style={[styles.chip,documentIds.includes(doc.id)&&styles.chipOn]}><Text style={[styles.chipText,documentIds.includes(doc.id)&&styles.chipTextOn]}>{doc.name}</Text></Pressable>)}</View>
      <Pressable onPress={()=>setConsent(x=>!x)} style={styles.consent}><Ionicons name={consent?"checkbox":"square-outline"} size={20} color={consent?colors.accent:colors.muted}/><Text style={styles.muted}>I consent to submit these details and selected documents to this institution for scholarship review.</Text></Pressable>
      <Pressable disabled={busy} onPress={submit} style={styles.primary}><Text style={styles.primaryText}>{busy?"Submitting…":"Submit application"}</Text></Pressable>
    </View>:null}
    <Text style={styles.sectionTitle}>{reviewer?"Institution scholarship queue":"My scholarship applications"}</Text>
    {applications.length===0&&!loading?<View style={styles.empty}><Text style={styles.muted}>No scholarship applications yet.</Text></View>:null}
    {applications.map(item=><View key={item.id} style={styles.application}><View style={styles.row}><Text style={styles.programTitle}>{item.programTitle}</Text><Text style={styles.status}>{item.status.replaceAll("_"," ")}</Text></View><Text style={styles.muted}>{item.academicYear} · {new Date(item.createdAt).toLocaleDateString()}</Text>{item.studentNote?<Text style={styles.muted}>{item.studentNote}</Text>:null}{item.reviewNote?<Text style={styles.review}>Institution note: {item.reviewNote}</Text>:null}
      {reviewer&&["submitted","needs_correction"].includes(item.status)?<><TextInput style={styles.input} value={notes[item.id]||""} onChangeText={value=>setNotes(x=>({...x,[item.id]:value}))} placeholder="Review note" placeholderTextColor={colors.muted} maxLength={500}/>{(["needs_correction","rejected","approved"] as const).map(status=><Pressable key={status} disabled={busy} onPress={()=>act(()=>reviewInstitutionScholarship(item.id,status,notes[item.id]||""),"Application review updated.")} style={styles.secondary}><Text style={styles.secondaryText}>{status.replaceAll("_"," ")}</Text></Pressable>)}</>:null}
      {student&&["submitted","needs_correction"].includes(item.status)?<Pressable disabled={busy} onPress={()=>act(()=>withdrawInstitutionScholarship(item.id),"Application withdrawn.")} style={styles.secondary}><Text style={styles.secondaryText}>Withdraw application</Text></Pressable>:null}
    </View>)}
    <Text style={styles.footnote}>SecureID does not submit government applications or guarantee eligibility or approval. Institution document previews require the separate consent configured by your institution.</Text>
  </ScrollView></SafeAreaView>;
}
const styles=StyleSheet.create({safe:{flex:1,backgroundColor:colors.background},content:{padding:18,paddingBottom:42},back:{flexDirection:"row",alignItems:"center",gap:8,paddingVertical:8,marginBottom:18},backText:{color:colors.text,fontSize:13,fontWeight:"700"},eyebrow:{color:colors.accent,fontSize:10,fontWeight:"800",letterSpacing:1.4},title:{color:colors.text,fontSize:28,fontWeight:"900",marginTop:7},subtitle:{color:colors.muted,fontSize:13,lineHeight:19,marginTop:7,marginBottom:16},card:{padding:15,borderRadius:17,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border,marginBottom:12},sectionTitle:{color:colors.text,fontSize:16,fontWeight:"800",marginBottom:8},muted:{color:colors.muted,fontSize:12,lineHeight:18},input:{marginTop:10,paddingHorizontal:12,paddingVertical:11,borderRadius:11,borderWidth:1,borderColor:colors.border,backgroundColor:colors.background,color:colors.text,fontSize:13},multiline:{minHeight:70,textAlignVertical:"top"},label:{color:colors.text,fontSize:12,fontWeight:"700",marginTop:14},chips:{flexDirection:"row",flexWrap:"wrap",gap:7,marginTop:8},chip:{padding:9,borderRadius:10,borderWidth:1,borderColor:colors.border},chipOn:{borderColor:colors.accent,backgroundColor:"#123746"},chipText:{color:colors.muted,fontSize:11},chipTextOn:{color:colors.accent},link:{flexDirection:"row",alignItems:"center",gap:9,paddingVertical:11,borderBottomWidth:1,borderBottomColor:colors.border},linkText:{color:colors.text,fontSize:13,fontWeight:"700"},program:{padding:11,borderWidth:1,borderColor:colors.border,borderRadius:12,marginTop:8,gap:5},programOn:{borderColor:colors.accent,backgroundColor:"#11293a"},programTitle:{color:colors.text,fontSize:14,fontWeight:"800",flex:1},primary:{alignItems:"center",padding:12,borderRadius:11,backgroundColor:colors.accent,marginTop:10},primaryText:{color:colors.background,fontSize:12,fontWeight:"800"},secondary:{alignItems:"center",padding:10,borderRadius:11,borderWidth:1,borderColor:colors.border,marginTop:8},secondaryText:{color:colors.text,fontSize:12,fontWeight:"700"},consent:{flexDirection:"row",alignItems:"center",gap:8,marginTop:12},row:{flexDirection:"row",alignItems:"center",gap:8},status:{color:colors.accent,fontSize:10,fontWeight:"800",textTransform:"uppercase"},application:{padding:14,borderRadius:15,borderWidth:1,borderColor:colors.border,backgroundColor:colors.surface,marginTop:9,gap:6},review:{color:"#8ce4bb",fontSize:12},empty:{padding:18,borderRadius:14,borderWidth:1,borderColor:colors.border,alignItems:"center",marginVertical:10},error:{color:"#ff9c91",padding:11,backgroundColor:"#34201f",borderRadius:10,marginVertical:8},message:{color:"#8ce4bb",padding:11,backgroundColor:"#14332b",borderRadius:10,marginVertical:8},loading:{padding:18,alignItems:"center",gap:8},footnote:{color:colors.muted,fontSize:11,lineHeight:17,marginTop:14,textAlign:"center"}});
