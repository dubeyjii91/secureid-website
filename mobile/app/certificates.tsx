import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { colors } from "../src/theme";
import {
  getInstitutionCertificates, issueInstitutionCertificate, listInstitutionMemberships,
  requestInstitutionCertificate, reviewInstitutionCertificate,
  type InstitutionCertificateRequest, type InstitutionMembership,
} from "../src/api";

const kinds = [
  { key: "bonafide", label: "Bonafide" },
  { key: "character", label: "Character" },
  { key: "transfer", label: "Transfer" },
  { key: "fee_clearance", label: "Fee clearance" },
] as const;
const statusColor = (status: string) => status === "issued" || status === "approved" ? colors.accent : status === "rejected" ? colors.danger : colors.warning;

export default function CertificatesScreen() {
  const [memberships, setMemberships] = useState<InstitutionMembership[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [items, setItems] = useState<InstitutionCertificateRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [issued, setIssued] = useState<{ serialNumber: string; verificationPath: string; institutionName?: string } | null>(null);
  const [certificateType, setCertificateType] = useState<InstitutionCertificateRequest["certificateType"]>("bonafide");
  const [studentName, setStudentName] = useState("");
  const [studentNumber, setStudentNumber] = useState("");
  const [purpose, setPurpose] = useState("");

  const activeMemberships = memberships.filter(m => m.status === "active" && ["student", "institution_admin", "reviewer", "read_only"].includes(m.role));
  const membership = activeMemberships.find(m => m.institutionId === selectedId) || activeMemberships[0] || null;
  const canRequest = membership?.role === "student";
  const canReview = membership?.role === "institution_admin" || membership?.role === "reviewer";
  const canIssue = membership?.role === "institution_admin";

  const load = useCallback(async (quiet = false) => {
    quiet ? setRefreshing(true) : setLoading(true);
    setError("");
    try {
      const result = await listInstitutionMemberships();
      const active = (result.memberships || []).filter(m => m.status === "active" && ["student", "institution_admin", "reviewer", "read_only"].includes(m.role));
      setMemberships(active);
      const chosen = active.find(m => m.institutionId === selectedId) || active[0] || null;
      if (chosen) {
        setSelectedId(chosen.institutionId);
        const data = await getInstitutionCertificates(chosen.institutionId);
        setItems(data.requests || []);
      } else {
        setItems([]);
      }
    } catch (e: any) {
      setError(e?.message || "Certificate services could not be loaded.");
    } finally {
      setLoading(false); setRefreshing(false);
    }
  }, [selectedId]);

  useEffect(() => { void load(); }, [load]);

  const chooseInstitution = async (id: string) => {
    setSelectedId(id); setBusy(true); setError(""); setNotice(""); setIssued(null);
    try {
      const data = await getInstitutionCertificates(id);
      setItems(data.requests || []);
    } catch (e: any) { setError(e?.message || "Certificate requests could not be loaded."); }
    finally { setBusy(false); }
  };

  const submitRequest = async () => {
    if (!membership) return;
    if (studentName.trim().length < 2 || studentNumber.trim().length < 2 || purpose.trim().length < 5) {
      Alert.alert("Complete the request", "Enter your legal name, student number and the certificate purpose.");
      return;
    }
    setBusy(true); setError(""); setNotice("");
    try {
      await requestInstitutionCertificate(membership.institutionId, {
        certificateType, studentName: studentName.trim(), studentNumber: studentNumber.trim(), purpose: purpose.trim(),
      });
      setStudentName(""); setStudentNumber(""); setPurpose("");
      setNotice("Certificate request submitted to your institution.");
      await load(true);
    } catch (e: any) { setError(e?.message || "Certificate request could not be submitted."); }
    finally { setBusy(false); }
  };

  const review = (item: InstitutionCertificateRequest, status: "approved" | "rejected") => {
    const note = status === "approved" ? "Reviewed against institution records." : "Request not approved. Contact the institution office for details.";
    Alert.alert(status === "approved" ? "Approve request?" : "Reject request?", "This records an institution administrative decision; it is not government identity verification.", [
      { text: "Cancel", style: "cancel" },
      { text: status === "approved" ? "Approve" : "Reject", style: status === "rejected" ? "destructive" : "default", onPress: async () => {
        if (!membership) return;
        setBusy(true); setError(""); setNotice("");
        try {
          await reviewInstitutionCertificate(membership.institutionId, item.id, status, note);
          setNotice("Certificate request " + status + ".");
          await load(true);
        } catch (e: any) { setError(e?.message || "The request could not be reviewed."); }
        finally { setBusy(false); }
      } },
    ]);
  };

  const issue = async (item: InstitutionCertificateRequest) => {
    if (!membership) return;
    setBusy(true); setError(""); setNotice(""); setIssued(null);
    try {
      const result = await issueInstitutionCertificate(membership.institutionId, item.id);
      setIssued(result.certificate);
      setNotice("Certificate issued. Save the verification link now; it is shown only once.");
      await load(true);
    } catch (e: any) { setError(e?.message || "Certificate could not be issued."); }
    finally { setBusy(false); }
  };

  const label = (value: string) => value.replaceAll("_", " ").replace(/\b\w/g, c => c.toUpperCase());

  return <SafeAreaView style={styles.safe}>
    <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} tintColor={colors.accent}/>}>
      <Pressable onPress={() => router.back()} style={styles.back}><Ionicons name="arrow-back" size={20} color={colors.text}/><Text style={styles.backText}>Back</Text></Pressable>
      <View style={styles.header}><View style={styles.icon}><Ionicons name="ribbon-outline" size={25} color={colors.accent}/></View><View style={{flex:1}}><Text style={styles.eyebrow}>SECUREID · INSTITUTION SERVICES</Text><Text style={styles.title}>Certificates</Text><Text style={styles.subtitle}>Request, review and issue institution certificates.</Text></View></View>

      {loading ? <View style={styles.loading}><ActivityIndicator color={colors.accent}/><Text style={styles.muted}>Loading certificate services…</Text></View> : null}
      {!loading && activeMemberships.length > 1 ? <View style={styles.card}><Text style={styles.sectionTitle}>Institution</Text><View style={styles.chips}>{activeMemberships.map(m => <Pressable key={m.institutionId} onPress={() => chooseInstitution(m.institutionId)} style={[styles.chip, membership?.institutionId === m.institutionId && styles.chipActive]}><Text style={[styles.chipText, membership?.institutionId === m.institutionId && styles.chipTextActive]}>{m.institutionName}</Text></Pressable>)}</View></View> : null}
      {!loading && !membership ? <View style={styles.empty}><Ionicons name="school-outline" size={30} color={colors.muted}/><Text style={styles.emptyTitle}>No active institution connection</Text><Text style={styles.muted}>Your school or college must connect your SecureID account before certificate services are available.</Text></View> : null}

      {!loading && membership ? <>
        <View style={styles.roleCard}><Ionicons name="shield-checkmark-outline" size={18} color={colors.accent}/><Text style={styles.roleText}>{membership.institutionName} · {label(membership.role)}</Text></View>
        {canRequest ? <View style={styles.card}>
          <Text style={styles.sectionTitle}>Request a certificate</Text>
          <Text style={styles.muted}>Your institution will review the request before issuing any certificate.</Text>
          <View style={styles.chips}>{kinds.map(k => <Pressable key={k.key} onPress={() => setCertificateType(k.key)} style={[styles.chip, certificateType === k.key && styles.chipActive]}><Text style={[styles.chipText, certificateType === k.key && styles.chipTextActive]}>{k.label}</Text></Pressable>)}</View>
          <Text style={styles.fieldLabel}>Student legal name</Text><TextInput value={studentName} onChangeText={setStudentName} placeholder="As recorded by your institution" placeholderTextColor={colors.muted} style={styles.input} maxLength={120}/>
          <Text style={styles.fieldLabel}>Student / roll number</Text><TextInput value={studentNumber} onChangeText={setStudentNumber} placeholder="Your student number" placeholderTextColor={colors.muted} style={styles.input} maxLength={60}/>
          <Text style={styles.fieldLabel}>Purpose</Text><TextInput value={purpose} onChangeText={setPurpose} placeholder="Why do you need this certificate?" placeholderTextColor={colors.muted} style={[styles.input,styles.multiline]} multiline maxLength={300}/>
          <Pressable disabled={busy} onPress={submitRequest} style={[styles.primary,busy&&styles.disabled]}><Text style={styles.primaryText}>{busy ? "Please wait…" : "Submit certificate request"}</Text></Pressable>
        </View> : null}

        <View style={styles.sectionHead}><Text style={styles.sectionTitle}>{canRequest ? "My certificate requests" : "Certificate request queue"}</Text><Text style={styles.count}>{items.length}</Text></View>
        {items.length ? items.map(item => <View key={item.id} style={styles.requestCard}>
          <View style={styles.requestTop}><Text style={styles.requestTitle}>{label(item.certificateType)} · {item.studentName}</Text><Text style={[styles.status,{color:statusColor(item.status)}]}>{label(item.status)}</Text></View>
          <Text style={styles.detail}>{canRequest ? "Student no. " + item.studentNumber : item.studentEmail + " · Student no. " + item.studentNumber}</Text>
          <Text style={styles.detail}>Purpose: {item.purpose}</Text>
          {item.reviewNote ? <Text style={styles.note}>Institution note: {item.reviewNote}</Text> : null}
          {item.serialNumber ? <Text style={styles.serial}>Serial: {item.serialNumber} · Issued {item.issuedAt ? new Date(item.issuedAt).toLocaleDateString("en-IN") : ""}</Text> : null}
          {canReview && item.status === "pending" ? <View style={styles.actions}><Pressable disabled={busy} onPress={() => review(item,"approved")} style={styles.secondary}><Text style={styles.secondaryText}>Approve</Text></Pressable><Pressable disabled={busy} onPress={() => review(item,"rejected")} style={styles.secondary}><Text style={styles.secondaryText}>Reject</Text></Pressable></View> : null}
          {canIssue && item.status === "approved" ? <Pressable disabled={busy} onPress={() => issue(item)} style={styles.primary}><Text style={styles.primaryText}>Issue certificate</Text></Pressable> : null}
        </View>) : <View style={styles.empty}><Text style={styles.muted}>No certificate requests yet.</Text></View>}
      </> : null}

      {issued ? <View style={styles.issuedCard}><Ionicons name="checkmark-circle" size={24} color={colors.accent}/><Text style={styles.sectionTitle}>Certificate issued · {issued.serialNumber}</Text><Text style={styles.detail}>Institution: {issued.institutionName || membership?.institutionName}</Text><Text style={styles.fieldLabel}>One-time verification path</Text><Text selectable style={styles.token}>{issued.verificationPath}</Text><Text style={styles.note}>Copy and securely share this verification path with the student. It cannot be recovered after leaving this screen.</Text></View> : null}
      {error ? <View style={styles.alert}><Text style={styles.alertText}>{error}</Text></View> : null}
      {notice ? <View style={styles.notice}><Text style={styles.noticeText}>{notice}</Text></View> : null}
      <Text style={styles.footnote}>An issued certificate is an institution record, not government identity verification. A public verification result confirms only that SecureID can match the institution-issued record.</Text>
    </ScrollView>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  safe:{flex:1,backgroundColor:colors.background},content:{padding:18,paddingBottom:42,gap:13},
  back:{flexDirection:"row",alignItems:"center",gap:8,paddingVertical:8},backText:{color:colors.text,fontSize:13,fontWeight:"700"},
  header:{flexDirection:"row",alignItems:"center",gap:13,marginTop:6,marginBottom:8},icon:{width:48,height:48,borderRadius:15,backgroundColor:colors.surface,alignItems:"center",justifyContent:"center",borderWidth:1,borderColor:colors.border},
  eyebrow:{color:colors.accent,fontSize:9,fontWeight:"900",letterSpacing:1.1},title:{color:colors.text,fontSize:25,fontWeight:"900",marginTop:3},subtitle:{color:colors.muted,fontSize:11,marginTop:4},
  loading:{padding:35,alignItems:"center",gap:10},muted:{color:colors.muted,fontSize:12,lineHeight:18},card:{padding:16,borderRadius:17,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border,gap:10},
  sectionTitle:{color:colors.text,fontSize:16,fontWeight:"900"},chips:{flexDirection:"row",flexWrap:"wrap",gap:7,marginVertical:5},chip:{paddingHorizontal:11,paddingVertical:9,borderRadius:11,borderWidth:1,borderColor:colors.border,backgroundColor:colors.background},chipActive:{borderColor:colors.accent,backgroundColor:"#14303b"},chipText:{color:colors.muted,fontSize:11,fontWeight:"700"},chipTextActive:{color:colors.accent},
  fieldLabel:{color:colors.text,fontSize:11,fontWeight:"800",marginTop:3},input:{borderWidth:1,borderColor:colors.border,borderRadius:11,paddingHorizontal:12,paddingVertical:11,color:colors.text,backgroundColor:colors.background,fontSize:13},multiline:{minHeight:75,textAlignVertical:"top"},
  primary:{alignItems:"center",paddingVertical:13,paddingHorizontal:15,borderRadius:11,backgroundColor:colors.accent,marginTop:5},primaryText:{color:"#07111f",fontSize:12,fontWeight:"900"},disabled:{opacity:0.5},
  roleCard:{flexDirection:"row",alignItems:"center",gap:8,padding:12,borderRadius:12,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border},roleText:{color:colors.text,fontSize:11,fontWeight:"700",flex:1},
  sectionHead:{flexDirection:"row",alignItems:"center",justifyContent:"space-between",marginTop:8},count:{color:colors.accent,fontSize:12,fontWeight:"900"},
  requestCard:{padding:15,borderRadius:15,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border,gap:8},requestTop:{flexDirection:"row",justifyContent:"space-between",gap:8,alignItems:"flex-start"},requestTitle:{color:colors.text,fontSize:13,fontWeight:"800",flex:1},status:{fontSize:10,fontWeight:"900",textTransform:"uppercase"},detail:{color:colors.muted,fontSize:11,lineHeight:17},note:{color:colors.warning,fontSize:10,lineHeight:16},serial:{color:colors.accent,fontSize:11,fontWeight:"800"},actions:{flexDirection:"row",gap:8},secondary:{flex:1,alignItems:"center",padding:11,borderRadius:10,borderWidth:1,borderColor:colors.border},secondaryText:{color:colors.text,fontSize:11,fontWeight:"800"},
  empty:{alignItems:"center",padding:22,gap:8,borderRadius:14,backgroundColor:colors.surface},emptyTitle:{color:colors.text,fontSize:14,fontWeight:"800"},issuedCard:{padding:16,borderRadius:16,borderWidth:1,borderColor:colors.accent,backgroundColor:colors.surface,gap:9},token:{color:colors.accent,fontSize:12,fontWeight:"800"},footnote:{color:colors.muted,fontSize:10,lineHeight:16,marginTop:8},alert:{padding:12,borderRadius:11,backgroundColor:"#3b2028"},alertText:{color:"#ffb7c3",fontSize:11},notice:{padding:12,borderRadius:11,backgroundColor:"#16312b"},noticeText:{color:"#9be2c2",fontSize:11},
});
