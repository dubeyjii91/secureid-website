import { useEffect, useState } from "react";
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { colors } from "../src/theme";
import { getIdentityProfile, getSmartFillSuggestions, grantSmartFillConsent, revokeSmartFillConsent, saveSmartFillManualData, acknowledgeSmartFillReview, type SmartFillSuggestion } from "../src/api";

const FORM_ID = "mobile-identity-profile";
const FIELDS = [
  ["personal.full_name", "Full name"], ["personal.date_of_birth", "Date of birth (YYYY-MM-DD)"],
  ["personal.age", "Age"], ["contact.email", "Email"], ["contact.phone", "Phone"],
  ["address.full", "Full address"], ["education.institution", "Institution / college"],
  ["identity.student_id", "Student ID"], ["identity.identity_id", "SecureID identity ID"],
  ["identity.government_id", "Government ID"],
  ["family.father_name", "Father’s name"], ["family.mother_name", "Mother’s name"],
  ["family.guardian_name", "Guardian’s name"], ["family.guardian_relationship", "Guardian relationship"],
  ["family.spouse_name", "Spouse name"], ["family.emergency_contact_name", "Emergency contact name"],
  ["family.emergency_contact_relationship", "Emergency contact relationship"], ["family.emergency_contact_phone", "Emergency contact phone"],
  ["personal.nationality", "Nationality"], ["personal.place_of_birth", "Place of birth"],
] as const;

export default function SmartFillScreen() {
  const [values, setValues] = useState<Record<string,string>>({});
  const [suggestions, setSuggestions] = useState<SmartFillSuggestion[]>([]);
  const [consented, setConsented] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reviewToken, setReviewToken] = useState("");
  const [message, setMessage] = useState("Choose your data sources and grant consent before preparing suggestions.");

  useEffect(() => {
    let active = true;
    void getIdentityProfile().then(({profile}) => {
      if (!active) return;
      const map: Record<string,string> = {
        "personal.full_name": profile.name || "",
        "personal.date_of_birth": profile.dateOfBirth || "",
        "personal.age": profile.age || "",
        "contact.email": profile.email || "",
        "contact.phone": profile.phone || "",
        "address.full": profile.address || "",
        "education.institution": profile.college || "",
        "identity.student_id": profile.studentId || "",
        "identity.identity_id": profile.identityId || "",
        "identity.government_id": profile.governmentId || "",
        "family.father_name": profile.fatherName || "",
        "family.mother_name": profile.motherName || "",
        "family.guardian_name": profile.guardianName || "",
        "family.guardian_relationship": profile.guardianRelationship || "",
        "family.spouse_name": profile.spouseName || "",
        "family.emergency_contact_name": profile.emergencyContactName || "",
        "family.emergency_contact_relationship": profile.emergencyContactRelationship || "",
        "family.emergency_contact_phone": profile.emergencyContactPhone || "",
        "personal.nationality": profile.nationality || "",
        "personal.place_of_birth": profile.placeOfBirth || "",
      };
      setValues(map);
    }).catch((error:any) => setMessage(error?.message || "Identity profile could not be loaded."));
    return () => { active = false; };
  }, []);

  async function allowSources() {
    setBusy(true);
    try {
      await grantSmartFillConsent(FORM_ID, FIELDS.map(([key]) => key), ["identity", "manual"]);
      setConsented(true); setReviewToken(""); setMessage("Consent saved for My Identity and your manually saved SmartFill data.");
    } catch (error:any) { Alert.alert("Consent not saved", error?.message || "Please try again."); }
    finally { setBusy(false); }
  }

  async function prepare() {
    setBusy(true); setReviewToken("");
    try {
      const result = await getSmartFillSuggestions(FORM_ID);
      const next = result.suggestions || [];
      setSuggestions(next);
      setValues((current) => {
        const merged = {...current};
        for (const item of next) if (item.eligible && item.value) merged[item.fieldKey] = item.value;
        return merged;
      });
      setMessage(next.length ? "Check every suggested value. Conflicts and invalid values need correction." : "No saved suggestions yet. Add values below and save them to your private SmartFill store.");
    } catch (error:any) { Alert.alert("Could not prepare SmartFill", error?.message || "Please try again."); }
    finally { setBusy(false); }
  }

  async function saveManual() {
    const fields = Object.fromEntries(Object.entries(values).filter(([,value]) => value.trim()));
    if (!Object.keys(fields).length) { Alert.alert("No values", "Enter at least one value to save."); return; }
    setBusy(true);
    try {
      await saveSmartFillManualData(fields);
      setMessage("Your entered values were encrypted and saved. Prepare suggestions again to review them.");
      setReviewToken("");
    } catch (error:any) { Alert.alert("Could not save values", error?.message || "Check the field format and try again."); }
    finally { setBusy(false); }
  }

  async function confirmReview() {
    const keys = suggestions.map((item) => item.fieldKey);
    if (!keys.length) { Alert.alert("Nothing to review", "Prepare suggestions first."); return; }
    const invalid = suggestions.filter((item) => !item.eligible || !values[item.fieldKey]?.trim());
    if (invalid.length) { Alert.alert("Review required", "Resolve every conflict or invalid suggestion before confirming."); return; }
    setBusy(true);
    try {
      const result = await acknowledgeSmartFillReview(FORM_ID, keys);
      setReviewToken(result.reviewToken);
      setMessage("Review recorded. This short-lived token is for a reviewed form submission; it does not verify your identity.");
    } catch (error:any) { Alert.alert("Review not recorded", error?.message || "Prepare suggestions again and retry."); }
    finally { setBusy(false); }
  }

  async function revoke() {
    setBusy(true);
    try { await revokeSmartFillConsent(FORM_ID); setConsented(false); setSuggestions([]); setReviewToken(""); setMessage("SmartFill consent revoked for this mobile form."); }
    catch (error:any) { Alert.alert("Could not revoke consent", error?.message || "Please try again."); }
    finally { setBusy(false); }
  }

  return <SafeAreaView style={styles.safe}><ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
    <Pressable onPress={() => router.back()} style={styles.back}><Ionicons name="arrow-back" size={20} color={colors.text}/><Text style={styles.backText}>Back</Text></Pressable>
    <View style={styles.heroIcon}><Ionicons name="flash-outline" size={28} color={colors.accent}/></View>
    <Text style={styles.title}>Universal SmartFill</Text>
    <Text style={styles.subtitle}>Use your saved identity details and information you enter to prepare forms faster. Nothing is submitted automatically.</Text>
    <View style={styles.notice}><Ionicons name="lock-closed-outline" size={18} color={colors.accent}/><Text style={styles.noticeText}>Explicit consent · encrypted storage · review before use · no automatic submission</Text></View>
    <Text style={styles.section}>1. Data permission</Text>
    <Text style={styles.body}>SmartFill can read My Identity and your private manual SmartFill data for this mobile form.</Text>
    <Pressable disabled={busy} onPress={allowSources} style={styles.primary}><Text style={styles.primaryText}>{consented ? "Refresh consent" : "Grant explicit consent"}</Text></Pressable>
    {consented && <Pressable disabled={busy} onPress={revoke} style={styles.secondary}><Text style={styles.secondaryText}>Revoke consent</Text></Pressable>}
    <Text style={styles.section}>2. Prepare and review</Text>
    <Pressable disabled={busy || !consented} onPress={prepare} style={[styles.primary,(!consented || busy)&&styles.disabled]}>{busy?<ActivityIndicator color={colors.background}/>:<Text style={styles.primaryText}>Prepare suggestions</Text>}</Pressable>
    <Text style={styles.status}>{message}</Text>
    <Text style={styles.section}>3. Confirm your values</Text>
    {FIELDS.map(([key,label]) => {
      const suggestion = suggestions.find((item) => item.fieldKey === key);
      return <View key={key} style={styles.field}><View style={styles.fieldHeader}><Text style={styles.label}>{label}</Text>{suggestion && <Text style={[styles.source, !suggestion.eligible && {color:colors.danger}]}>{suggestion.status} · {Math.round(suggestion.confidence*100)}%</Text>}</View><TextInput value={values[key] || ""} onChangeText={(value) => {setValues((current)=>({...current,[key]:value}));setReviewToken("");}} placeholder={label} placeholderTextColor={colors.muted} autoCapitalize="none" style={styles.input} secureTextEntry={key==="identity.government_id"} />{suggestion?.note ? <Text style={styles.note}>{suggestion.note}</Text> : null}</View>;
    })}
    <Pressable disabled={busy} onPress={saveManual} style={styles.secondary}><Text style={styles.secondaryText}>Save entered values securely</Text></Pressable>
    <Pressable disabled={busy || !consented || !suggestions.length} onPress={confirmReview} style={[styles.primary,(!consented || !suggestions.length || busy)&&styles.disabled]}><Text style={styles.primaryText}>I reviewed all suggestions</Text></Pressable>
    {reviewToken ? <View style={styles.review}><Ionicons name="checkmark-circle" size={20} color={colors.accent}/><Text style={styles.reviewText}>Review recorded. Token expires in 15 minutes. No form has been submitted.</Text></View> : null}
    <Text style={styles.disclaimer}>Source labels describe where information came from; they are not government or institutional verification. Check every value against your original documents.</Text>
  </ScrollView></SafeAreaView>;
}

const styles=StyleSheet.create({
 safe:{flex:1,backgroundColor:colors.background},content:{padding:20,paddingBottom:42},back:{flexDirection:"row",alignItems:"center",gap:8,marginBottom:20},backText:{color:colors.text,fontWeight:"700"},
 heroIcon:{width:54,height:54,borderRadius:17,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border,alignItems:"center",justifyContent:"center"},
 title:{color:colors.text,fontSize:27,fontWeight:"800",marginTop:14},subtitle:{color:colors.muted,fontSize:13,lineHeight:20,marginTop:8},
 notice:{flexDirection:"row",gap:10,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border,borderRadius:14,padding:13,marginTop:18},noticeText:{color:colors.text,fontSize:12,lineHeight:18,flex:1},
 section:{color:colors.text,fontSize:17,fontWeight:"800",marginTop:24,marginBottom:9},body:{color:colors.muted,fontSize:13,lineHeight:19,marginBottom:12},
 primary:{backgroundColor:colors.accent,borderRadius:13,padding:15,alignItems:"center",marginTop:10},primaryText:{color:colors.background,fontWeight:"800",fontSize:14},secondary:{borderWidth:1,borderColor:colors.border,borderRadius:13,padding:14,alignItems:"center",marginTop:10},secondaryText:{color:colors.text,fontWeight:"700"},disabled:{opacity:0.45},
 status:{color:colors.muted,fontSize:12,lineHeight:18,marginTop:12},field:{marginTop:13},fieldHeader:{flexDirection:"row",justifyContent:"space-between",alignItems:"center",gap:8},label:{color:colors.text,fontSize:12,fontWeight:"700"},source:{color:colors.accent,fontSize:10,textTransform:"uppercase",fontWeight:"800"},input:{marginTop:7,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border,borderRadius:12,paddingHorizontal:13,paddingVertical:12,color:colors.text,fontSize:14},note:{color:colors.muted,fontSize:11,lineHeight:16,marginTop:5},
 review:{flexDirection:"row",gap:8,alignItems:"center",marginTop:14,padding:12,backgroundColor:colors.surface,borderRadius:12},reviewText:{color:colors.text,fontSize:12,flex:1,lineHeight:18},disclaimer:{color:colors.muted,fontSize:11,lineHeight:17,marginTop:18}
});
