import { useState } from "react";
import { ActivityIndicator, Pressable, SafeAreaView, StyleSheet, Text, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { acceptInstitutionStaffInvitation } from "../src/api";
import { colors } from "../src/theme";

export default function StaffInvitationScreen() {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const accept = async () => {
    const raw = value.trim();
    const match = raw.match(/[?&]token=([^&]+)/);\n    const token = match ? decodeURIComponent(match[1]) : raw;
    if (!token) { setError("Paste the invitation link or token."); return; }
    setBusy(true); setError(""); setMessage("");
    try {
      const result = await acceptInstitutionStaffInvitation(token);
      setMessage(`You joined ${result.membership.institutionName}. Staff attendance access is active.`);
      setValue("");
    } catch (e: any) {
      setError(e?.message || "Invitation could not be accepted. Sign in with the invited verified email and retry.");
    } finally { setBusy(false); }
  };

  return <SafeAreaView style={styles.safe}>
    <View style={styles.content}>
      <Pressable onPress={() => router.back()} style={styles.back}><Ionicons name="arrow-back" size={20} color={colors.text}/><Text style={styles.backText}>Back</Text></Pressable>
      <View style={styles.icon}><Ionicons name="mail-open-outline" size={30} color={colors.accent}/></View>
      <Text style={styles.title}>Accept school invitation</Text>
      <Text style={styles.copy}>Paste the one-time invitation link or token shared by your school principal. Sign in with the same verified email address that was invited. MFA is required.</Text>
      <TextInput value={value} onChangeText={setValue} autoCapitalize="none" autoCorrect={false} multiline placeholder="Paste invitation link or token" placeholderTextColor={colors.muted} style={styles.input}/>
      <Pressable accessibilityRole="button" disabled={busy || !value.trim()} onPress={accept} style={[styles.button,(busy || !value.trim())&&styles.disabled]}>
        {busy ? <ActivityIndicator color="#fff"/> : <Text style={styles.buttonText}>Accept invitation</Text>}
      </Pressable>
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
      {message ? <Text style={styles.success}>{message}</Text> : null}
    </View>
  </SafeAreaView>;
}

const styles=StyleSheet.create({
 safe:{flex:1,backgroundColor:colors.background},content:{padding:22,flex:1},
 back:{flexDirection:"row",alignItems:"center",gap:8,paddingVertical:8},backText:{color:colors.text,fontWeight:"700"},
 icon:{width:62,height:62,borderRadius:20,backgroundColor:colors.surface,alignItems:"center",justifyContent:"center",marginTop:44,borderWidth:1,borderColor:colors.border},
 title:{fontSize:26,fontWeight:"900",color:colors.text,marginTop:22},copy:{fontSize:14,lineHeight:21,color:colors.muted,marginTop:10,marginBottom:22},
 input:{minHeight:110,borderWidth:1,borderColor:colors.border,borderRadius:14,padding:14,color:colors.text,backgroundColor:colors.surface,textAlignVertical:"top"},
 button:{marginTop:16,minHeight:50,borderRadius:14,backgroundColor:colors.accent,alignItems:"center",justifyContent:"center"},disabled:{opacity:.5},buttonText:{color:"#fff",fontWeight:"800"},
 error:{color:colors.danger,marginTop:16,lineHeight:20},success:{color:colors.accent,marginTop:16,lineHeight:20}
});
