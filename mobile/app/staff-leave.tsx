import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { colors } from "../src/theme";
import { getInstitutionStaffLeave, listInstitutionMemberships, requestInstitutionStaffLeave, type InstitutionMembership, type StaffLeaveRequest } from "../src/api";

const TYPES = ["casual", "sick", "earned", "duty", "unpaid", "other"];

export default function StaffLeaveScreen() {
  const [membership, setMembership] = useState<InstitutionMembership | null>(null);
  const [requests, setRequests] = useState<StaffLeaveRequest[]>([]);
  const [leaveType, setLeaveType] = useState("casual");
  const [startsOn, setStartsOn] = useState("");
  const [endsOn, setEndsOn] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(true);
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async (quiet = false) => {
    quiet ? setRefreshing(true) : setBusy(true);
    setError("");
    try {
      const data = await listInstitutionMemberships();
      const staffMembership = (data.memberships || []).find(item => item.status === "active" && item.role === "reviewer");
      if (!staffMembership) throw new Error("No active staff membership was found. Ask your institution administrator to activate your staff account.");
      setMembership(staffMembership);
      const leave = await getInstitutionStaffLeave(staffMembership.institutionId);
      setRequests(leave.requests || []);
    } catch (e: any) { setError(e?.message || "Your leave requests could not be loaded."); }
    finally { setBusy(false); setRefreshing(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function submit() {
    if (!membership) return;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startsOn) || !/^\d{4}-\d{2}-\d{2}$/.test(endsOn) || endsOn < startsOn || reason.trim().length < 5) {
      setError("Enter valid dates and a reason of at least five characters."); return;
    }
    setSaving(true); setError(""); setNotice("");
    try {
      await requestInstitutionStaffLeave(membership.institutionId, { leaveType, startsOn, endsOn, reason: reason.trim() });
      setReason(""); setNotice("Leave request submitted for institution review.");
      const result = await getInstitutionStaffLeave(membership.institutionId); setRequests(result.requests || []);
    } catch (e: any) { setError(e?.message || "Leave request could not be submitted."); }
    finally { setSaving(false); }
  }

  return <SafeAreaView style={styles.safe}>
    <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} tintColor={colors.accent} />}>
      <Pressable onPress={() => router.back()} style={styles.back}><Ionicons name="arrow-back" size={20} color={colors.text} /><Text style={styles.backText}>Home</Text></Pressable>
      <Text style={styles.eyebrow}>SECUREID · STAFF SELF-SERVICE</Text><Text style={styles.title}>My staff leave</Text>
      <Text style={styles.subtitle}>{membership?.institutionName || "Your institution"} · Submit a request and follow its review status.</Text>
      {busy ? <View style={styles.loading}><ActivityIndicator color={colors.accent} /><Text style={styles.muted}>Loading staff leave…</Text></View> : null}
      {!busy && !membership && error ? <View style={styles.notice}><Text style={styles.error}>{error}</Text><Pressable onPress={() => load()}><Text style={styles.retry}>Try again</Text></Pressable></View> : null}
      {!busy && membership ? <View style={styles.form}>
        <Text style={styles.sectionTitle}>New leave request</Text>
        <Text style={styles.label}>Leave type</Text><View style={styles.chips}>{TYPES.map(type => <Pressable key={type} onPress={() => setLeaveType(type)} style={[styles.chip, leaveType === type && styles.chipActive]}><Text style={[styles.chipText, leaveType === type && styles.chipTextActive]}>{type}</Text></Pressable>)}</View>
        <Text style={styles.label}>From (YYYY-MM-DD)</Text><TextInput accessibilityLabel="Leave start date" value={startsOn} onChangeText={setStartsOn} placeholder="2027-01-15" placeholderTextColor={colors.muted} style={styles.input} editable={!saving} />
        <Text style={styles.label}>To (YYYY-MM-DD)</Text><TextInput accessibilityLabel="Leave end date" value={endsOn} onChangeText={setEndsOn} placeholder="2027-01-16" placeholderTextColor={colors.muted} style={styles.input} editable={!saving} />
        <Text style={styles.label}>Reason</Text><TextInput accessibilityLabel="Leave reason" multiline value={reason} onChangeText={setReason} placeholder="Explain your leave request…" placeholderTextColor={colors.muted} style={[styles.input, styles.multiline]} editable={!saving} />
        <Pressable accessibilityRole="button" disabled={saving} onPress={submit} style={[styles.submit, saving && styles.disabled]}><Text style={styles.submitText}>{saving ? "Submitting…" : "Submit leave request"}</Text></Pressable>
      </View> : null}
      {error && membership ? <View style={styles.notice}><Text style={styles.error}>{error}</Text></View> : null}
      {notice ? <View style={styles.notice}><Text style={styles.success}>{notice}</Text></View> : null}
      {!busy && membership ? <><Text style={styles.sectionTitle}>My requests · {requests.length}</Text>{requests.length ? requests.map(item => <View key={item.id} style={styles.record}><View style={styles.recordTop}><Text style={styles.recordTitle}>{item.leaveType.toUpperCase()}</Text><Text style={[styles.status, item.status === "approved" && styles.approved, item.status === "rejected" && styles.rejected]}>{item.status}</Text></View><Text style={styles.meta}>{item.startsOn} to {item.endsOn}</Text><Text style={styles.body}>{item.reason}</Text>{item.reviewNote ? <Text style={styles.meta}>Review note: {item.reviewNote}</Text> : null}</View>) : <View style={styles.empty}><Ionicons name="calendar-outline" size={26} color={colors.muted} /><Text style={styles.muted}>You have not submitted a leave request yet.</Text></View>}</> : null}
      <Text style={styles.privacy}>Leave requests are reviewed by your institution administrator. SecureID records the decision; it does not approve leave automatically.</Text>
    </ScrollView>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background }, content: { padding: 18, paddingBottom: 44 },
  back: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 8, marginBottom: 18 }, backText: { color: colors.text, fontSize: 13, fontWeight: "700" },
  eyebrow: { color: colors.accent, fontSize: 10, fontWeight: "800", letterSpacing: 1.4 }, title: { color: colors.text, fontSize: 28, fontWeight: "900", marginTop: 7 }, subtitle: { color: colors.muted, fontSize: 13, lineHeight: 19, marginTop: 6, marginBottom: 18 },
  loading: { padding: 28, alignItems: "center", gap: 10 }, muted: { color: colors.muted, fontSize: 11, lineHeight: 17 }, sectionTitle: { color: colors.text, fontSize: 16, fontWeight: "900", marginTop: 18, marginBottom: 9 },
  form: { padding: 14, borderRadius: 15, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border }, label: { color: colors.muted, fontSize: 10, fontWeight: "800", marginTop: 10, marginBottom: 5 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6 }, chip: { paddingHorizontal: 10, paddingVertical: 8, borderRadius: 9, borderWidth: 1, borderColor: colors.border }, chipActive: { borderColor: colors.accent, backgroundColor: "#153444" }, chipText: { color: colors.muted, fontSize: 10, fontWeight: "700", textTransform: "capitalize" }, chipTextActive: { color: colors.accent },
  input: { paddingHorizontal: 12, paddingVertical: 11, borderRadius: 10, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background, color: colors.text, fontSize: 12 }, multiline: { minHeight: 95, textAlignVertical: "top" },
  submit: { alignItems: "center", padding: 13, borderRadius: 11, backgroundColor: colors.accent, marginTop: 14 }, submitText: { color: "#07111f", fontSize: 11, fontWeight: "900" }, disabled: { opacity: 0.45 },
  record: { padding: 13, borderRadius: 12, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, marginBottom: 8 }, recordTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" }, recordTitle: { color: colors.text, fontSize: 12, fontWeight: "900" }, status: { color: colors.warning, fontSize: 10, fontWeight: "900", textTransform: "capitalize" }, approved: { color: colors.accent }, rejected: { color: "#ffaaaa" }, meta: { color: colors.muted, fontSize: 10, marginTop: 6 }, body: { color: colors.text, fontSize: 11, lineHeight: 17, marginTop: 8 },
  empty: { padding: 20, borderRadius: 14, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, alignItems: "center", gap: 9 }, notice: { padding: 13, borderRadius: 12, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, marginTop: 10 }, error: { color: "#ffaaaa", fontSize: 12 }, success: { color: colors.accent, fontSize: 12, fontWeight: "700" }, retry: { color: colors.accent, fontWeight: "800", marginTop: 8 }, privacy: { color: colors.muted, fontSize: 10, lineHeight: 16, marginTop: 22, textAlign: "center" },
});
