import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { colors } from "../src/theme";
import { getParentPortalChild, getParentPortalChildren, type ParentPortalChild, type ParentPortalChildData } from "../src/api";

const money = (paise: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(Number(paise || 0) / 100);

export default function ParentPortalScreen() {
  const [children, setChildren] = useState<ParentPortalChild[]>([]);
  const [selected, setSelected] = useState<ParentPortalChild | null>(null);
  const [data, setData] = useState<ParentPortalChildData | null>(null);
  const [busy, setBusy] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [childBusy, setChildBusy] = useState(false);

  const loadChildren = useCallback(async (quiet = false) => {
    quiet ? setRefreshing(true) : setBusy(true);
    setError("");
    try {
      const result = await getParentPortalChildren();
      const next = result.children || [];
      setChildren(next);
      if (selected && !next.some(item => item.institutionId === selected.institutionId && item.studentUserId === selected.studentUserId)) {
        setSelected(null); setData(null);
      }
    } catch (e: any) { setError(e?.message || "Linked children could not be loaded."); }
    finally { setBusy(false); setRefreshing(false); }
  }, [selected]);

  const openChild = useCallback(async (child: ParentPortalChild) => {
    setSelected(child); setData(null); setError(""); setChildBusy(true);
    try { setData(await getParentPortalChild(child.institutionId, child.studentUserId)); }
    catch (e: any) { setError(e?.message || "Child records could not be loaded."); }
    finally { setChildBusy(false); }
  }, []);

  useEffect(() => { void loadChildren(); }, []);

  return <SafeAreaView style={styles.safe}>
    <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => loadChildren(true)} tintColor={colors.accent} />}>
      <Pressable onPress={() => router.back()} style={styles.back}><Ionicons name="arrow-back" size={20} color={colors.text} /><Text style={styles.backText}>Home</Text></Pressable>
      <Text style={styles.eyebrow}>SECUREID · FAMILY ACCESS</Text>
      <Text style={styles.title}>Parent Portal</Text>
      <Text style={styles.subtitle}>Read-only access to school records for children explicitly linked to your verified SecureID account.</Text>
      {busy ? <View style={styles.loading}><ActivityIndicator color={colors.accent} /><Text style={styles.muted}>Loading linked children…</Text></View> : null}
      {!busy && error && !selected ? <View style={styles.notice}><Text style={styles.error}>{error}</Text><Pressable onPress={() => loadChildren()}><Text style={styles.retry}>Try again</Text></Pressable></View> : null}
      {!busy && !children.length && !error ? <View style={styles.empty}><Ionicons name="people-outline" size={30} color={colors.muted} /><Text style={styles.cardTitle}>No child linked yet</Text><Text style={styles.muted}>Ask the school administrator to link your verified SecureID email after confirming guardian authorization.</Text></View> : null}
      {children.length ? <><Text style={styles.sectionTitle}>Your linked children</Text>{children.map(child => <Pressable key={child.institutionId + child.studentUserId} onPress={() => openChild(child)} style={[styles.childCard, selected?.studentUserId === child.studentUserId && selected?.institutionId === child.institutionId && styles.selected]}><View style={styles.childIcon}><Ionicons name="school-outline" size={20} color={colors.accent} /></View><View style={{ flex: 1 }}><Text style={styles.cardTitle}>{child.studentNumber || "Student"}</Text><Text style={styles.meta}>{child.institutionName}</Text><Text style={styles.meta}>{child.relationship} · {child.studentEmail}</Text></View><Ionicons name="chevron-forward" size={18} color={colors.muted} /></Pressable>)}</> : null}
      {selected && childBusy ? <View style={styles.loading}><ActivityIndicator color={colors.accent} /><Text style={styles.muted}>Loading child records…</Text></View> : null}
      {selected && error ? <View style={styles.notice}><Text style={styles.error}>{error}</Text><Pressable onPress={() => openChild(selected)}><Text style={styles.retry}>Retry child records</Text></Pressable></View> : null}
      {selected && data ? <><View style={styles.childHeading}><Text style={styles.sectionTitle}>{data.child?.studentNumber || "Student record"}</Text><Text style={styles.meta}>{data.child?.institutionName || selected.institutionName} · {data.child?.studentEmail || selected.studentEmail}</Text></View>
        <Text style={styles.sectionTitle}>Attendance · {data.attendance?.length || 0}</Text>
        {data.attendance?.length ? data.attendance.slice(0, 30).map((item, index) => <View key={index} style={styles.row}><View style={{ flex: 1 }}><Text style={styles.rowTitle}>{item.subject}</Text><Text style={styles.meta}>{item.date}</Text></View><Text style={styles.status}>{item.status}</Text></View>) : <Text style={styles.muted}>No attendance entries published yet.</Text>}
        <Text style={styles.sectionTitle}>Fees & dues</Text>
        {data.invoices?.length ? data.invoices.map(item => <View key={item.id} style={styles.record}><View style={styles.recordTop}><Text style={styles.rowTitle}>{item.feeHead}</Text><Text style={styles.amount}>{money(item.amountPaise)}</Text></View><Text style={styles.meta}>{item.dueDate || "No due date"} · {item.status}</Text><Text style={styles.meta}>Cash paid {money(item.paidPaise || 0)} · Refunded {money(item.refundedPaise || 0)} · Waived {money(item.waivedPaise || 0)} · Pending waiver {money(item.pendingWaiverPaise || 0)}</Text><Text style={styles.balance}>Outstanding {money(item.outstandingPaise ?? Math.max(0, item.amountPaise - (item.paidPaise || 0)))}</Text>{item.installments?.length?<View style={styles.installments}><Text style={styles.meta}>Installment schedule</Text>{item.installments.map(part=><Text key={part.installmentNumber} style={styles.meta}>#{part.installmentNumber} · {part.dueDate} · {money(part.amountPaise)} · Paid {money(part.paidPaise)} · Waived {money(part.waivedPaise)} · {part.status}</Text>)}</View>:null}</View>) : <Text style={styles.muted}>No fee invoices available.</Text>}
        <Text style={styles.sectionTitle}>School transport</Text>
        {data.transport?.length ? data.transport.map(item=><View key={item.id} style={styles.record}><Text style={styles.rowTitle}>{item.routeName} · {item.routeCode}</Text><Text style={styles.meta}>{item.registrationNumber} · {item.vehicleType} · Driver {item.driverName}{item.driverPhone?" · "+item.driverPhone:""}</Text><Text style={styles.meta}>Pickup {item.stopName} · {item.pickupTime||"Not set"} · Drop {item.dropTime||"Not set"}</Text><Text style={styles.meta}>{item.academicYear} · Effective {item.effectiveFrom}</Text><Text style={styles.balance}>Transport fee {money(item.feePaise)}</Text></View>) : <Text style={styles.muted}>No active transport assignment available.</Text>}
        <Text style={styles.sectionTitle}>Exam results</Text>
        {data.results?.length ? data.results.map((item, index) => <View key={index} style={styles.row}><View style={{ flex: 1 }}><Text style={styles.rowTitle}>{item.title}</Text><Text style={styles.meta}>{item.subject} · {item.examDate}</Text></View><Text style={styles.status}>{(item.marksHundredths / 100).toFixed(2)} / {(item.totalMarksHundredths / 100).toFixed(2)}</Text></View>) : <Text style={styles.muted}>No published results available.</Text>}
        <Text style={styles.sectionTitle}>School notices & circulars</Text>
        {data.notices?.length ? data.notices.map(item => <View key={item.id} style={styles.record}><Text style={styles.rowTitle}>{item.title}</Text><Text style={styles.meta}>{item.subject || "School notice"} · {new Date(item.createdAt).toLocaleDateString()}</Text><Text style={styles.body}>{item.body}</Text></View>) : <Text style={styles.muted}>No school notices published yet.</Text>}
        <Text style={styles.sectionTitle}>Homework & assignments</Text>
        {data.homework?.length ? data.homework.map(item => <View key={item.id} style={styles.record}><Text style={styles.rowTitle}>{item.title}</Text><Text style={styles.meta}>{item.subject || "General"} · Due {item.dueAt ? new Date(item.dueAt).toLocaleDateString() : "Not specified"}</Text><Text style={styles.body}>{item.body}</Text></View>) : <Text style={styles.muted}>No homework published yet.</Text>}
      </> : null}
      <Text style={styles.privacy}>Privacy: only active parent-child links are accepted by the server. Parent Portal is read-only; the institution can revoke a link at any time.</Text>
    </ScrollView>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background }, content: { padding: 18, paddingBottom: 44 },
  back: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 8, marginBottom: 18 }, backText: { color: colors.text, fontSize: 13, fontWeight: "700" },
  eyebrow: { color: colors.accent, fontSize: 10, fontWeight: "800", letterSpacing: 1.4 }, title: { color: colors.text, fontSize: 28, fontWeight: "900", marginTop: 7 }, subtitle: { color: colors.muted, fontSize: 13, lineHeight: 19, marginTop: 6, marginBottom: 18 },
  loading: { padding: 28, alignItems: "center", gap: 10 }, muted: { color: colors.muted, fontSize: 11, lineHeight: 17 },
  sectionTitle: { color: colors.text, fontSize: 16, fontWeight: "900", marginTop: 18, marginBottom: 9 },
  childCard: { flexDirection: "row", alignItems: "center", gap: 11, padding: 13, borderRadius: 14, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, marginBottom: 9 }, selected: { borderColor: colors.accent }, childIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: "#153444", alignItems: "center", justifyContent: "center" },
  cardTitle: { color: colors.text, fontSize: 13, fontWeight: "900" }, meta: { color: colors.muted, fontSize: 10, marginTop: 4 }, childHeading: { paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: colors.border },
  row: { flexDirection: "row", alignItems: "center", gap: 10, padding: 12, borderRadius: 12, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, marginBottom: 7 }, rowTitle: { color: colors.text, fontSize: 12, fontWeight: "800" }, status: { color: colors.accent, fontSize: 10, fontWeight: "800", textTransform: "capitalize" },
  installments: { marginTop: 8, padding: 9, borderRadius: 10, backgroundColor: colors.background, gap: 4 },
  record: { padding: 13, borderRadius: 12, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, marginBottom: 8 }, recordTop: { flexDirection: "row", justifyContent: "space-between", gap: 8 }, amount: { color: colors.text, fontSize: 12, fontWeight: "800" }, balance: { color: colors.accent, fontSize: 11, fontWeight: "900", marginTop: 7 }, body: { color: colors.text, fontSize: 11, lineHeight: 17, marginTop: 8 },
  empty: { padding: 20, borderRadius: 14, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, alignItems: "center", gap: 9 }, notice: { padding: 14, borderRadius: 12, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border }, error: { color: "#ffaaaa", fontSize: 12 }, retry: { color: colors.accent, fontWeight: "800", marginTop: 8 }, privacy: { color: colors.muted, fontSize: 10, lineHeight: 16, marginTop: 22, textAlign: "center" },
});
