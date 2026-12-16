import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { colors } from "../src/theme";
import { getInstitutionWorkspaceOverview, listInstitutionMemberships, type InstitutionMembership, type InstitutionWorkspaceOverview } from "../src/api";

function Metric({ label, value, icon }: { label: string; value: string; icon: keyof typeof Ionicons.glyphMap }) {
  return <View style={styles.metric}><View style={styles.metricIcon}><Ionicons name={icon} size={20} color={colors.accent}/></View><Text style={styles.metricValue}>{value}</Text><Text style={styles.metricLabel}>{label}</Text></View>;
}

export default function SchoolWorkspaceScreen() {
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [membership, setMembership] = useState<InstitutionMembership | null>(null);
  const [overview, setOverview] = useState<InstitutionWorkspaceOverview | null>(null);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const result = await listInstitutionMemberships();
        const memberships = (result.memberships || []).filter((item) => item.status === "active");
        const admin = memberships.find((item) => /principal|institution[_ -]?admin|school[_ -]?admin/i.test(item.role + " " + (item.baseRole || "")));
        if (!admin) {
          if (active) setError("No active principal or institution administrator membership was found for this account. Ask your institution administrator to activate the correct role.");
          return;
        }
        if (active) setMembership(admin);
        const data = await getInstitutionWorkspaceOverview(admin.institutionId);
        if (active) setOverview(data);
      } catch (e: any) {
        if (active) setError(e?.message || "The school workspace could not be loaded. Please try again.");
      } finally {
        if (active) setBusy(false);
      }
    })();
    return () => { active = false; };
  }, []);

  return <SafeAreaView style={styles.safe}>
    <ScrollView contentContainerStyle={styles.content}>
      <Pressable onPress={() => router.back()} style={styles.back}><Ionicons name="arrow-back" size={20} color={colors.text}/><Text style={styles.backText}>Back to SecureID</Text></Pressable>
      <View style={styles.heading}><Text style={styles.eyebrow}>SECUREID · INSTITUTION</Text><Text style={styles.title}>School dashboard</Text><Text style={styles.subtitle}>A live overview of your institution workspace.</Text></View>
      {busy && <View style={styles.loading}><ActivityIndicator color={colors.accent}/><Text style={styles.muted}>Loading your institution securely…</Text></View>}
      {!busy && error ? <View style={styles.notice}><Ionicons name="alert-circle-outline" size={22} color={colors.warning}/><Text style={styles.noticeText}>{error}</Text></View> : null}
      {membership && overview ? <>
        <View style={styles.schoolCard}><View style={styles.schoolIcon}><Ionicons name="school" size={25} color={colors.accent}/></View><View style={{flex:1}}><Text style={styles.schoolName}>{membership.institutionName}</Text><Text style={styles.role}>{membership.role.replace(/[_-]/g," ")}</Text></View><View style={styles.activeDot}/></View>
        <View style={styles.grid}>
          <Metric label="Students" value={overview.students.toLocaleString("en-IN")} icon="people-outline"/>
          <Metric label="Staff members" value={overview.staff.toLocaleString("en-IN")} icon="briefcase-outline"/>
          <Metric label="Classes / courses" value={overview.courses.toLocaleString("en-IN")} icon="book-outline"/>
          <Metric label="Fees collected" value={new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR",maximumFractionDigits:0}).format(overview.collectedPaise/100)} icon="wallet-outline"/>
        </View>
        <View style={styles.notice}><Ionicons name="information-circle-outline" size={21} color={colors.accent}/><Text style={styles.noticeText}>This is the first mobile school overview. Detailed academic and administration workflows still need mobile integration and end-to-end verification; use the SecureID website for those modules meanwhile.</Text></View>
      </> : null}
    </ScrollView>
  </SafeAreaView>;
}

const styles=StyleSheet.create({
 safe:{flex:1,backgroundColor:colors.background},content:{padding:20,paddingBottom:40},
 back:{flexDirection:"row",alignItems:"center",gap:8,paddingVertical:8},backText:{color:colors.text,fontSize:13,fontWeight:"700"},
 heading:{marginTop:22,marginBottom:22},eyebrow:{color:colors.accent,fontSize:10,fontWeight:"800",letterSpacing:1.5},title:{color:colors.text,fontSize:29,fontWeight:"900",marginTop:8},subtitle:{color:colors.muted,fontSize:14,marginTop:7},
 loading:{padding:25,alignItems:"center",gap:12},muted:{color:colors.muted,fontSize:13},
 schoolCard:{flexDirection:"row",alignItems:"center",gap:13,padding:17,borderRadius:18,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border,marginBottom:16},
 schoolIcon:{width:48,height:48,borderRadius:15,backgroundColor:"#153444",alignItems:"center",justifyContent:"center"},schoolName:{color:colors.text,fontSize:16,fontWeight:"800"},role:{color:colors.muted,fontSize:12,marginTop:4,textTransform:"capitalize"},activeDot:{width:9,height:9,borderRadius:5,backgroundColor:"#39c99a"},
 grid:{flexDirection:"row",flexWrap:"wrap",gap:12},metric:{width:"48%",flexGrow:1,minHeight:132,padding:15,borderRadius:17,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border},metricIcon:{width:38,height:38,borderRadius:12,backgroundColor:"#153444",alignItems:"center",justifyContent:"center"},metricValue:{color:colors.text,fontSize:22,fontWeight:"900",marginTop:12},metricLabel:{color:colors.muted,fontSize:12,marginTop:4},
 notice:{flexDirection:"row",alignItems:"flex-start",gap:10,padding:15,marginTop:18,borderRadius:15,backgroundColor:"#24251f",borderWidth:1,borderColor:"#51482c"},noticeText:{flex:1,color:"#e8d7a7",fontSize:12,lineHeight:19}
});