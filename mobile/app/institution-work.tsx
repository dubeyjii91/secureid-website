import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { colors } from "../src/theme";
import {
  createInstitutionWorkItem, getInstitutionOperations, listInstitutionMemberships,
  updateInstitutionWorkItem, type InstitutionMembership, type InstitutionOperations, type InstitutionWorkItem,
} from "../src/api";

const parsePermissions = (value: string) => { try { return JSON.parse(value || "[]") as string[]; } catch { return []; } };
const dateLabel = (value?: string | null) => value ? new Date(value + (value.length === 10 ? "T12:00:00" : "")).toLocaleDateString() : "";

export default function InstitutionWorkScreen() {
  const [memberships, setMemberships] = useState<InstitutionMembership[]>([]);
  const [institutionId, setInstitutionId] = useState("");
  const [data, setData] = useState<InstitutionOperations | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [department, setDepartment] = useState("");
  const [assignedTo, setAssignedTo] = useState("");
  const [title, setTitle] = useState("");
  const [details, setDetails] = useState("");
  const [dueAt, setDueAt] = useState("");
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});

  const load = useCallback(async (quiet = false, selected = institutionId) => {
    if (quiet) setRefreshing(true); else setLoading(true);
    setError("");
    try {
      const result = await listInstitutionMemberships();
      const active = (result.memberships || []).filter(item => item.status === "active" && ["institution_admin", "reviewer", "read_only", "student"].includes(item.role));
      setMemberships(active);
      const chosen = active.find(item => item.institutionId === selected) || active[0];
      if (!chosen) { setData(null); setInstitutionId(""); return; }
      setInstitutionId(chosen.institutionId);
      setData(await getInstitutionOperations(chosen.institutionId));
    } catch (e: any) { setError(e?.message || "Institution tasks could not be loaded."); }
    finally { setLoading(false); setRefreshing(false); }
  }, [institutionId]);

  useEffect(() => { void load(false, ""); }, []);
  const membership = memberships.find(item => item.institutionId === institutionId);
  const assignments = data?.assignments || [];
  const departments = [...new Set(assignments.map(item => item.department))];
  const selectedDepartmentAssignments = assignments.filter(item => item.department === department);
  const canAssign = data?.role === "institution_admin" || assignments.some(item => parsePermissions(item.permissionsJson).includes("tasks.assign"));
  const tasks = data?.tasks || [];

  function chooseInstitution(id: string) {
    setInstitutionId(id);
    setDepartment(""); setAssignedTo("");
    void load(false, id);
  }

  async function change(item: InstitutionWorkItem, status: "in_progress" | "completed" | "approved" | "returned") {
    const note = reviewNotes[item.id] || "";
    if ((status === "approved" || status === "returned") && note.trim().length < 4) {
      setError("Add a review note of at least four characters before approving or returning work.");
      return;
    }
    setBusyId(item.id); setError(""); setNotice("");
    try {
      await updateInstitutionWorkItem(institutionId, item.id, status, note.trim());
      setNotice(status === "completed" ? "Work submitted for approval." : status === "approved" ? "Work approved." : status === "returned" ? "Work returned with your note." : "Task started.");
      await load(true, institutionId);
    } catch (e: any) { setError(e?.message || "Task status could not be updated."); }
    finally { setBusyId(""); }
  }

  async function createTask() {
    if (!department || !assignedTo || title.trim().length < 2) { setError("Choose a department and staff member, then enter a task title."); return; }
    setBusyId("create"); setError(""); setNotice("");
    try {
      await createInstitutionWorkItem(institutionId, { department, assignedTo, title: title.trim(), details: details.trim(), dueAt: dueAt.trim() });
      setTitle(""); setDetails(""); setDueAt(""); setAssignedTo("");
      setNotice("Task assigned to the department member.");
      await load(true, institutionId);
    } catch (e: any) { setError(e?.message || "Task could not be assigned."); }
    finally { setBusyId(""); }
  }

  return <SafeAreaView style={styles.safe}>
    <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} tintColor={colors.accent}/>}>
      <Pressable style={styles.back} onPress={() => router.back()}><Ionicons name="arrow-back" size={20} color={colors.text}/><Text style={styles.backText}>Back</Text></Pressable>
      <Text style={styles.eyebrow}>SECUREID · INSTITUTION WORKSPACE</Text>
      <Text style={styles.title}>Tasks & approvals</Text>
      <Text style={styles.subtitle}>Department work stays within your institution and follows the assigned approval permissions.</Text>

      {memberships.length > 1 ? <View style={styles.card}><Text style={styles.sectionTitle}>Institution</Text><View style={styles.chips}>{memberships.map(item => <Pressable key={item.institutionId} onPress={() => chooseInstitution(item.institutionId)} style={[styles.chip, institutionId === item.institutionId && styles.chipActive]}><Text style={[styles.chipText, institutionId === item.institutionId && styles.chipTextActive]}>{item.institutionName}</Text></Pressable>)}</View></View> : null}
      {membership && <View style={styles.roleCard}><Ionicons name="shield-checkmark-outline" size={18} color={colors.accent}/><Text style={styles.roleText}>{membership.institutionName} · {membership.role.replaceAll("_", " ")}</Text></View>}
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
      {notice ? <Text accessibilityRole="alert" style={styles.notice}>{notice}</Text> : null}
      {loading ? <View style={styles.loading}><ActivityIndicator color={colors.accent}/><Text style={styles.muted}>Loading institution work…</Text></View> : null}
      {!loading && !membership ? <View style={styles.empty}><Ionicons name="business-outline" size={28} color={colors.muted}/><Text style={styles.emptyTitle}>No active institution connection</Text><Text style={styles.muted}>Your institution must connect your SecureID account before work items can appear.</Text></View> : null}

      {!loading && data && canAssign ? <View style={styles.card}>
        <Text style={styles.sectionTitle}>Assign department task</Text>
        <Text style={styles.muted}>Choose a colleague with an active assignment in the selected department.</Text>
        <Text style={styles.label}>Department</Text>
        <View style={styles.chips}>{departments.map(value => <Pressable key={value} onPress={() => { setDepartment(value); setAssignedTo(""); }} style={[styles.chip, department === value && styles.chipActive]}><Text style={[styles.chipText, department === value && styles.chipTextActive]}>{value}</Text></Pressable>)}</View>
        <Text style={styles.label}>Assigned staff</Text>
        <View style={styles.chips}>{selectedDepartmentAssignments.map(item => <Pressable key={item.id} onPress={() => setAssignedTo(item.userId)} style={[styles.chip, assignedTo === item.userId && styles.chipActive]}><Text style={[styles.chipText, assignedTo === item.userId && styles.chipTextActive]}>{item.email}</Text></Pressable>)}</View>
        <TextInput accessibilityLabel="Task title" value={title} onChangeText={setTitle} placeholder="Task title" placeholderTextColor={colors.muted} maxLength={140} style={styles.input}/>
        <TextInput accessibilityLabel="Task details" value={details} onChangeText={setDetails} placeholder="Details (optional)" placeholderTextColor={colors.muted} multiline style={[styles.input, styles.multiline]}/>
        <TextInput accessibilityLabel="Due date" value={dueAt} onChangeText={setDueAt} placeholder="Due date YYYY-MM-DD (optional)" placeholderTextColor={colors.muted} maxLength={10} style={styles.input}/>
        <Pressable accessibilityRole="button" disabled={busyId === "create"} onPress={createTask} style={[styles.primary, busyId === "create" && styles.disabled]}><Text style={styles.primaryText}>{busyId === "create" ? "Assigning…" : "Assign task"}</Text></Pressable>
      </View> : null}

      {!loading && tasks.length === 0 ? <View style={styles.empty}><Ionicons name="checkbox-outline" size={28} color={colors.muted}/><Text style={styles.emptyTitle}>No tasks to show</Text><Text style={styles.muted}>{canAssign ? "Assign the first task above." : "When work is assigned to you or your department, it will appear here."}</Text></View> : null}
      {tasks.map(item => <View key={item.id} style={styles.taskCard}>
        <View style={styles.taskTop}><Text style={styles.department}>{item.department}</Text><Text style={[styles.status, item.status === "approved" && styles.status_approved, item.status === "completed" && styles.status_completed, item.status === "in_progress" && styles.status_in_progress, item.status === "pending" && styles.status_pending, item.status === "returned" && styles.status_returned]}>{item.status.replaceAll("_", " ")}</Text></View>
        <Text style={styles.taskTitle}>{item.title}</Text>
        {item.details ? <Text style={styles.taskDetails}>{item.details}</Text> : null}
        <Text style={styles.meta}>Assigned to {item.assigneeEmail}{item.dueAt ? " · Due " + dateLabel(item.dueAt) : ""}</Text>
        {item.reviewNote ? <Text style={styles.review}>Review: {item.reviewNote}</Text> : null}
        {item.assignedTo === data?.currentUserId && ["pending", "returned"].includes(item.status) ? <Pressable disabled={!!busyId} onPress={() => change(item, "in_progress")} style={styles.secondary}><Text style={styles.secondaryText}>{busyId === item.id ? "Please wait…" : "Start task"}</Text></Pressable> : null}
        {item.assignedTo === data?.currentUserId && ["pending", "in_progress", "returned"].includes(item.status) ? <Pressable disabled={!!busyId} onPress={() => change(item, "completed")} style={styles.primary}><Text style={styles.primaryText}>Submit for approval</Text></Pressable> : null}
        {item.status === "completed" && item.canApprove ? <View style={styles.reviewActions}>
          <TextInput accessibilityLabel={"Review note for " + item.title} value={reviewNotes[item.id] || ""} onChangeText={value => setReviewNotes(current => ({ ...current, [item.id]: value }))} placeholder="Review note (at least 4 characters)" placeholderTextColor={colors.muted} maxLength={800} style={styles.input}/>
          <Pressable disabled={!!busyId} onPress={() => change(item, "approved")} style={styles.primary}><Text style={styles.primaryText}>Approve work</Text></Pressable>
          <Pressable disabled={!!busyId} onPress={() => change(item, "returned")} style={styles.secondary}><Text style={styles.secondaryText}>Return for changes</Text></Pressable>
        </View> : null}
      </View>)}
      <Text style={styles.footnote}>Every action is checked again by the institution API against your active membership and department permissions.</Text>
    </ScrollView>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  safe:{flex:1,backgroundColor:colors.background},content:{padding:18,paddingBottom:42},back:{flexDirection:"row",alignItems:"center",gap:8,paddingVertical:8,marginBottom:18},backText:{color:colors.text,fontSize:13,fontWeight:"700"},
  eyebrow:{color:colors.accent,fontSize:10,fontWeight:"800",letterSpacing:1.4},title:{color:colors.text,fontSize:28,fontWeight:"900",marginTop:7},subtitle:{color:colors.muted,fontSize:13,lineHeight:19,marginTop:7,marginBottom:16},
  card:{padding:15,borderRadius:17,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border,marginBottom:12},sectionTitle:{color:colors.text,fontSize:16,fontWeight:"800",marginBottom:8},label:{color:colors.text,fontSize:12,fontWeight:"700",marginTop:14,marginBottom:6},
  roleCard:{flexDirection:"row",alignItems:"center",gap:8,padding:12,borderRadius:13,backgroundColor:"#102638",marginBottom:12},roleText:{color:colors.text,fontSize:12,fontWeight:"700",flex:1},muted:{color:colors.muted,fontSize:12,lineHeight:18},
  chips:{flexDirection:"row",flexWrap:"wrap",gap:7,marginTop:7},chip:{paddingHorizontal:10,paddingVertical:8,borderWidth:1,borderColor:colors.border,borderRadius:11,backgroundColor:colors.background},chipActive:{borderColor:colors.accent,backgroundColor:"#123746"},chipText:{color:colors.muted,fontSize:11,fontWeight:"600"},chipTextActive:{color:colors.accent},
  input:{marginTop:11,paddingHorizontal:12,paddingVertical:11,borderRadius:11,borderWidth:1,borderColor:colors.border,backgroundColor:colors.background,color:colors.text,fontSize:13},multiline:{minHeight:72,textAlignVertical:"top"},
  primary:{alignItems:"center",justifyContent:"center",padding:12,borderRadius:11,backgroundColor:colors.accent,marginTop:9},primaryText:{color:colors.background,fontSize:12,fontWeight:"800"},secondary:{alignItems:"center",justifyContent:"center",padding:11,borderRadius:11,borderWidth:1,borderColor:colors.border,marginTop:8},secondaryText:{color:colors.text,fontSize:12,fontWeight:"700"},disabled:{opacity:.6},
  taskCard:{padding:15,borderRadius:17,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border,marginBottom:11},taskTop:{flexDirection:"row",alignItems:"center",justifyContent:"space-between",gap:8},department:{color:colors.accent,fontSize:11,fontWeight:"800"},status:{color:colors.muted,fontSize:10,fontWeight:"800",textTransform:"uppercase"},status_pending:{color:"#e6bb61"},status_in_progress:{color:"#5ec8e5"},status_completed:{color:"#e6bb61"},status_approved:{color:"#6ad4a6"},status_returned:{color:"#f08a81"},status_cancelled:{color:colors.muted},
  taskTitle:{color:colors.text,fontSize:16,fontWeight:"800",marginTop:10},taskDetails:{color:colors.muted,fontSize:13,lineHeight:19,marginTop:5},meta:{color:colors.muted,fontSize:11,marginTop:8},review:{color:"#9ce4c4",fontSize:12,marginTop:8},reviewActions:{marginTop:8},
  empty:{padding:20,borderWidth:1,borderColor:colors.border,borderRadius:16,backgroundColor:colors.surface,alignItems:"center",marginTop:12},emptyTitle:{color:colors.text,fontSize:15,fontWeight:"800",marginTop:8,marginBottom:5},loading:{padding:20,alignItems:"center",gap:8},
  error:{color:"#ff9c91",padding:11,backgroundColor:"#34201f",borderRadius:10,marginVertical:8},notice:{color:"#8ce4bb",padding:11,backgroundColor:"#14332b",borderRadius:10,marginVertical:8},footnote:{color:colors.muted,fontSize:11,lineHeight:17,marginTop:14,textAlign:"center"}
});
