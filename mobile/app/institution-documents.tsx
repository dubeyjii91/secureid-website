import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";
import { colors } from "../src/theme";
import {
  createInstitutionReviewSubmission, getInstitutionReviewSubmissionAudit, grantInstitutionReviewFileAccess, listDocuments,
  listInstitutionMemberships, listMyInstitutionReviewSubmissions, revokeInstitutionReviewFileAccess,
  type DocumentRecord, type InstitutionMembership, type InstitutionReviewSubmission
} from "../src/api";

const purposes = ["College enrollment review","Scholarship application","Hostel admission","Exam registration","Student identity record"];

export default function InstitutionDocumentSubmissionScreen() {
  const [documents,setDocuments]=useState<DocumentRecord[]>([]);
  const [memberships,setMemberships]=useState<InstitutionMembership[]>([]);
  const [submissions,setSubmissions]=useState<InstitutionReviewSubmission[]>([]);
  const [auditBySubmission,setAuditBySubmission]=useState<Record<string,Array<{action:string;outcome?:string;createdAt:string;actorEmail:string}>>>({});
  const [institutionId,setInstitutionId]=useState("");
  const [documentId,setDocumentId]=useState("");
  const [purpose,setPurpose]=useState(purposes[0]);
  const [metadataConsent,setMetadataConsent]=useState(false);
  const [fileAccessConsent,setFileAccessConsent]=useState(false);
  const [busy,setBusy]=useState(false);
  const [loading,setLoading]=useState(true);
  const [refreshing,setRefreshing]=useState(false);

  const load=useCallback(async()=>{
    try{
      const [docs,members,records]=await Promise.all([listDocuments(),listInstitutionMemberships(),listMyInstitutionReviewSubmissions()]);
      setDocuments(docs.documents||[]);
      setMemberships(members.memberships||[]);
      setSubmissions(records||[]);
    }catch(error:any){
      if(error?.status===401)router.replace("/login");
      else if(error?.status===403)router.replace("/mfa");
      else Alert.alert("Institution documents unavailable",error?.message||"Unable to load your documents.");
    }finally{setLoading(false);setRefreshing(false);}
  },[]);
  useEffect(()=>{void load();},[load]);

  const studentMemberships=memberships.filter(item=>item.status==="active"&&item.role==="student");
  const selectedInstitution=studentMemberships.find(item=>item.institutionId===institutionId);

  async function submit(){
    if(!institutionId||!documentId){Alert.alert("Select required details","Choose your school and a Document Vault file.");return;}
    if(!metadataConsent){Alert.alert("Consent required","Agree to the metadata submission consent before submitting.");return;}
    setBusy(true);
    try{
      await createInstitutionReviewSubmission({institutionId,documentId,purpose,consent:metadataConsent,fileAccessConsent});
      setDocumentId("");setMetadataConsent(false);setFileAccessConsent(false);
      Alert.alert("Submitted","Your document reference was submitted. "+(fileAccessConsent?"The selected school may preview the actual file for 30 days under your separate consent.":"Only document metadata was shared; the file remains private."));
      await load();
    }catch(error:any){Alert.alert("Submission failed",error?.message||"Please try again.");}
    finally{setBusy(false);}
  }

  async function showAudit(item:InstitutionReviewSubmission){
    try{
      const result=await getInstitutionReviewSubmissionAudit(item.id);
      const events=[
        ...result.audit.map(entry=>({action:entry.action,outcome:undefined,createdAt:entry.createdAt,actorEmail:entry.actorEmail})),
        ...result.documentAccess.map(entry=>({action:"document_preview",outcome:entry.outcome,createdAt:entry.createdAt,actorEmail:entry.actorEmail}))
      ].sort((a,b)=>a.createdAt.localeCompare(b.createdAt));
      setAuditBySubmission(current=>({...current,[item.id]:events}));
    }catch(error:any){Alert.alert("Access history unavailable",error?.message||"Please try again.");}
  }
  async function grant(item:InstitutionReviewSubmission){
    setBusy(true);
    try{await grantInstitutionReviewFileAccess(item.id);Alert.alert("Access authorized","The selected institution can preview this file for 30 days.");await load();}
    catch(error:any){Alert.alert("Could not authorize preview",error?.message||"Please try again.");}
    finally{setBusy(false);}
  }
  function revoke(item:InstitutionReviewSubmission){
    Alert.alert("Revoke document preview?", "The institution will immediately lose access to the file. The submission metadata and review history remain.",[
      {text:"Cancel",style:"cancel"},
      {text:"Revoke access",style:"destructive",onPress:async()=>{
        setBusy(true);
        try{await revokeInstitutionReviewFileAccess(item.id);await load();}
        catch(error:any){Alert.alert("Could not revoke access",error?.message||"Please try again.");}
        finally{setBusy(false);}
      }}
    ]);
  }
  const activeFileAccess=(item:InstitutionReviewSubmission)=>Boolean(item.fileAccessConsentedAt&&item.fileAccessConsentVersion==="college-review-file-v1"&&item.fileAccessExpiresAt&&Date.parse(item.fileAccessExpiresAt)>Date.now());

  return <SafeAreaView style={styles.safe}>
    <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={()=>{setRefreshing(true);void load();}} tintColor={colors.accent}/>}>
      <Pressable onPress={()=>router.back()} style={styles.back}><Ionicons name="arrow-back" size={20} color={colors.text}/><Text style={styles.backText}>Back</Text></Pressable>
      <View style={styles.icon}><Ionicons name="document-text-outline" size={29} color={colors.accent}/></View>
      <Text style={styles.title}>Submit to school / college</Text>
      <Text style={styles.subtitle}>Choose a SecureID Vault document for an institution review. Metadata is shared by default; actual file preview needs separate, optional consent.</Text>
      {loading?<ActivityIndicator color={colors.accent} style={{margin:24}}/>:<>
        <Text style={styles.sectionTitle}>1. Select institution</Text>
        {studentMemberships.length===0?<Text style={styles.empty}>No active student institution membership is linked to this account.</Text>:studentMemberships.map(item=><Pressable key={item.institutionId} onPress={()=>setInstitutionId(item.institutionId)} style={[styles.choice,institutionId===item.institutionId&&styles.choiceActive]}><Ionicons name={institutionId===item.institutionId?"radio-button-on":"radio-button-off"} size={19} color={colors.accent}/><Text style={styles.choiceText}>{item.institutionName}</Text></Pressable>)}
        <Text style={styles.sectionTitle}>2. Select Vault document</Text>
        {documents.length===0?<Text style={styles.empty}>Your Document Vault is empty. Upload a document before submitting it.</Text>:documents.map(doc=><Pressable key={doc.id} onPress={()=>setDocumentId(doc.id)} style={[styles.choice,documentId===doc.id&&styles.choiceActive]}><Ionicons name={documentId===doc.id?"radio-button-on":"radio-button-off"} size={19} color={colors.accent}/><View style={styles.choiceCopy}><Text style={styles.choiceText}>{doc.name}</Text><Text style={styles.meta}>{doc.category||"general"} · {doc.mimeType}</Text></View></Pressable>)}
        <Text style={styles.sectionTitle}>3. Review purpose</Text>
        {purposes.map(item=><Pressable key={item} onPress={()=>setPurpose(item)} style={[styles.choice,purpose===item&&styles.choiceActive]}><Ionicons name={purpose===item?"radio-button-on":"radio-button-off"} size={19} color={colors.accent}/><Text style={styles.choiceText}>{item}</Text></Pressable>)}
        <View style={styles.consentCard}>
          <Text style={styles.consentTitle}>Required metadata consent</Text>
          <Text style={styles.consentText}>I consent to share the selected document's name, category, institution and stated purpose with {selectedInstitution?.institutionName||"the selected institution"} for this review. This does not share the file itself.</Text>
          <Pressable onPress={()=>setMetadataConsent(v=>!v)} style={styles.consentToggle}><Ionicons name={metadataConsent?"checkbox":"square-outline"} size={22} color={colors.accent}/><Text style={styles.choiceText}>I agree to share the selected document metadata for this review (required).</Text></Pressable>
          <Text style={styles.consentTitle}>Optional file-preview consent · 30 days</Text>
          <Text style={styles.consentText}>I separately authorize active reviewers, institution administrators and read-only institution members at this institution to preview the actual selected document file. This access expires after 30 days, can be revoked at any time, and every preview attempt is audited. This is not document or identity verification.</Text>
          <Pressable onPress={()=>setFileAccessConsent(v=>!v)} style={styles.consentToggle}><Ionicons name={fileAccessConsent?"checkbox":"square-outline"} size={22} color={colors.accent}/><Text style={styles.choiceText}>I separately authorize secure file preview for 30 days.</Text></Pressable>
        </View>
        <Pressable disabled={busy||!institutionId||!documentId||!metadataConsent||studentMemberships.length===0} onPress={submit} style={[styles.button,(busy||!institutionId||!documentId)&&styles.disabled]}>{busy?<ActivityIndicator color="#fff"/>:<Text style={styles.buttonText}>Submit document for review</Text>}</Pressable>
      </>}
      <Text style={styles.sectionTitle}>Your submissions</Text>
      {submissions.length===0?<Text style={styles.empty}>No institution document submissions yet.</Text>:submissions.map(item=><View key={item.id} style={styles.submission}>
        <View style={styles.submissionTop}><Text style={styles.submissionName}>{item.documentName}</Text><Text style={styles.status}>{item.status.replaceAll("_"," ")}</Text></View>
        <Text style={styles.meta}>{item.institutionName} · {item.purpose}</Text>
        <Text style={styles.access}>{activeFileAccess(item)?`File preview authorized until ${new Date(item.fileAccessExpiresAt!).toLocaleString()}`:"Metadata only · file not shared"}</Text>
        {item.fileAccessConsentedAt?<Pressable disabled={busy} onPress={()=>revoke(item)} style={styles.secondary}><Text style={styles.secondaryText}>Revoke saved file consent</Text></Pressable>:["submitted","needs_correction","approved"].includes(item.status)?<Pressable disabled={busy} onPress={()=>grant(item)} style={styles.secondary}><Text style={styles.secondaryText}>Authorize file preview for 30 days</Text></Pressable>:null}
        {item.reviewNote?<Text style={styles.meta}>Institution note: {item.reviewNote}</Text>:null}
        <Pressable onPress={()=>showAudit(item)} style={styles.secondary}><Text style={styles.secondaryText}>View access audit</Text></Pressable>
        {auditBySubmission[item.id]?.map((entry,index)=><Text key={index} style={styles.auditText}>{entry.action.replaceAll("_"," ")}{entry.outcome?` · ${entry.outcome}`:""} · {entry.actorEmail} · {new Date(entry.createdAt).toLocaleString("en-IN")}</Text>)}
      </View>)}
    </ScrollView>
  </SafeAreaView>;
}

const styles=StyleSheet.create({
 safe:{flex:1,backgroundColor:colors.background},content:{padding:20,paddingBottom:48},
 back:{flexDirection:"row",alignItems:"center",gap:8,paddingVertical:8},backText:{color:colors.text,fontWeight:"700"},
 icon:{width:62,height:62,borderRadius:20,backgroundColor:colors.surface,alignItems:"center",justifyContent:"center",marginTop:26,borderWidth:1,borderColor:colors.border},
 title:{fontSize:25,fontWeight:"900",color:colors.text,marginTop:18},subtitle:{fontSize:14,lineHeight:21,color:colors.muted,marginTop:8,marginBottom:18},
 sectionTitle:{fontSize:16,fontWeight:"900",color:colors.text,marginTop:22,marginBottom:10},
 choice:{flexDirection:"row",alignItems:"center",gap:10,padding:13,borderWidth:1,borderColor:colors.border,borderRadius:13,backgroundColor:colors.surface,marginBottom:8},
 choiceActive:{borderColor:colors.accent,backgroundColor:colors.surfaceRaised},choiceText:{color:colors.text,fontWeight:"700",flex:1},choiceCopy:{flex:1},meta:{fontSize:12,color:colors.muted,marginTop:4},
 empty:{padding:15,color:colors.muted,backgroundColor:colors.surface,borderRadius:12},
 consentCard:{marginTop:20,padding:15,borderRadius:15,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border},
 consentTitle:{fontSize:14,fontWeight:"900",color:colors.text,marginBottom:6},consentText:{fontSize:13,lineHeight:20,color:colors.muted,marginBottom:14},
 consentToggle:{flexDirection:"row",alignItems:"center",gap:10,paddingTop:8},
 button:{marginTop:16,minHeight:50,borderRadius:14,backgroundColor:colors.accent,alignItems:"center",justifyContent:"center"},disabled:{opacity:.45},buttonText:{color:"#fff",fontWeight:"900"},
 submission:{padding:15,borderRadius:14,borderWidth:1,borderColor:colors.border,backgroundColor:colors.surface,marginBottom:10},
 submissionTop:{flexDirection:"row",alignItems:"center",justifyContent:"space-between",gap:10},submissionName:{flex:1,color:colors.text,fontWeight:"900"},status:{fontSize:11,fontWeight:"800",color:colors.accent,textTransform:"capitalize"},
 access:{fontSize:12,color:colors.text,marginTop:8},auditText:{fontSize:11,color:colors.muted,marginTop:6,lineHeight:16},secondary:{alignSelf:"flex-start",marginTop:10,paddingVertical:9,paddingHorizontal:12,borderRadius:10,borderWidth:1,borderColor:colors.border},secondaryText:{fontSize:12,fontWeight:"800",color:colors.text}
});
