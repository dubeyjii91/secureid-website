import { useEffect, useState, type ComponentProps } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { colors } from "../src/theme";
import { getSession, listInstitutionMemberships, type InstitutionMembership } from "../src/api";
import { requireBiometricUnlock } from "../src/biometric";

type IconName = ComponentProps<typeof Ionicons>["name"];

function ActionCard({ icon, title, description, onPress }: {
  icon: IconName; title: string; description: string; onPress: () => void;
}) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.actionCard, pressed && styles.pressed]}>
      <View style={styles.actionIcon}><Ionicons name={icon} size={23} color={colors.accent} /></View>
      <View style={styles.actionCopy}>
        <Text style={styles.actionTitle}>{title}</Text>
        <Text style={styles.actionDescription}>{description}</Text>
      </View>
      <Ionicons name="chevron-forward" size={19} color={colors.muted} />
    </Pressable>
  );
}

export default function DashboardScreen() {
  const [activeTab, setActiveTab] = useState("Home");
  const [authChecking, setAuthChecking] = useState(true);
  const [userEmail, setUserEmail] = useState("");
  const [userRole, setUserRole] = useState("");
  const [institutionMembership, setInstitutionMembership] = useState<InstitutionMembership | null>(null);
  const institutionAdmin = institutionMembership?.role === "institution_admin";
  const institutionWorkspace = !!institutionMembership;
  const institutionLabel = institutionMembership?.institutionType === "school" ? "School" : institutionMembership?.institutionType === "university" ? "University" : "College";

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const biometricOk = await requireBiometricUnlock();
        if (!active) return;
        if (!biometricOk) {
          router.replace("/locked");
          return;
        }
        const result = await getSession();
        if (!active) return;
        setUserEmail(result.user?.email || "");
        setUserRole(result.user?.role || "");
        if (!result.user?.mfaVerified) router.replace("/mfa");
        try {
          const membershipData = await listInstitutionMemberships();
          const active = (membershipData.memberships || []).filter(item => item.status === "active");
          const selected = active.find(item => item.role === "institution_admin") || active.find(item => item.role !== "student") || active.find(item => item.role === "student") || null;
          setInstitutionMembership(selected);
        } catch { setInstitutionMembership(null); }
      } catch {
        if (active) router.replace("/login");
      } finally {
        if (active) setAuthChecking(false);
      }
    })();
    return () => { active = false; };
  }, []);

  if (authChecking) {
    return <SafeAreaView style={styles.safe}><View style={{flex:1,alignItems:"center",justifyContent:"center"}}><Ionicons name="shield-checkmark" size={34} color={colors.accent}/><Text style={{color:colors.muted,marginTop:12}}>Connecting securely…</Text></View></SafeAreaView>;
  }
  const tabs: { label: string; icon: IconName; route: "/" | "/vault" | "/share" | "/security" | "/attendance" }[] = [
    { label: "Home", icon: "grid-outline", route: "/" },
    { label: "Vault", icon: "folder-outline", route: "/vault" },
    { label: "Share", icon: "share-social-outline", route: "/share" },
    { label: "Security", icon: "shield-checkmark-outline", route: "/security" },
  ];

  return (
    <SafeAreaView style={styles.safe} edges={["top", "left", "right"]}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <View style={styles.brandMark}><Ionicons name="shield-checkmark" size={24} color={colors.background} /></View>
          <View style={styles.brandCopy}>
            <Text style={styles.brand}>SecureID</Text>
            <Text style={styles.brandSub}>{userEmail || "YOUR IDENTITY, IN YOUR CONTROL"}</Text>
          </View>
          <Pressable accessibilityLabel="Security center" onPress={() => router.push("/security")} style={styles.headerButton}>
            <Ionicons name="notifications-outline" size={22} color={colors.text} />
          </Pressable>
        </View>

        <View style={styles.hero}>
          <View style={styles.heroGlow} />
          <Text style={styles.eyebrow}>{institutionAdmin ? institutionLabel.toUpperCase() + " OPERATIONS" : institutionMembership ? institutionMembership.role === "student" ? "STUDENT WORKSPACE" : "INSTITUTION STAFF" : "SECURE IDENTITY WALLET"}</Text>
          <Text style={styles.heroTitle}>{institutionAdmin ? institutionMembership?.institutionName : institutionMembership ? institutionMembership.institutionName : "Your identity.\\nYour control."}</Text>
          <Text style={styles.heroBody}>{institutionAdmin ? "Your institution dashboard, academic workflow, staff operations and student services." : institutionMembership ? "Your institution notices, learning tools and role-scoped services." : "A private space for your documents and the identity details you choose to share."}</Text>
          <View style={styles.previewBadge}>
            <View style={styles.statusDot} />
            <Text style={styles.previewText}>SECURE SESSION · MFA VERIFIED</Text>
          </View>
        </View>

        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>{institutionMembership?.institutionName || "Your workspace"}</Text>
          <Text style={styles.sectionHint}>{institutionMembership ? institutionMembership.role.replaceAll("_", " ") : "Quick access"}</Text>
        </View>
        {userRole !== "owner" ? <ActionCard icon="people-outline" title="Parent Portal" description="View linked children attendance, fees, homework and results" onPress={() => router.push("/parent-portal")} /> : null}
        {institutionMembership ? <ActionCard icon="apps-outline" title="Campus services" description="Academic calendar, library, helpdesk and service queue" onPress={() => router.push("/campus-services")} /> : null}
        {institutionMembership?.role==="student" ? <ActionCard icon="bus-outline" title="My transport" description="View assigned route, vehicle, driver and pickup stop" onPress={() => router.push("/transport")} /> : null}
        {institutionAdmin ? <>
        <ActionCard icon="school-outline" title={institutionLabel + " operations"} description="Institution dashboard, academics, students, staff and finance" onPress={() => router.push("/school")} />
        <ActionCard icon="document-text-outline" title="Admission management" description="Review requests and record student admission decisions" onPress={() => router.push("/admissions")} />
        <ActionCard icon="checkbox-outline" title="Department tasks & approvals" description="Assign work, update progress and review completed tasks" onPress={() => router.push("/institution-work")} />
        <ActionCard icon="scan-outline" title="Staff QR attendance" description="Open and monitor institution attendance sessions" onPress={() => router.push("/attendance")} />
        <ActionCard icon="clipboard-outline" title="Class attendance" description="Mark the complete course roster in one save" onPress={() => router.push("/attendance-register")} />
        <ActionCard icon="megaphone-outline" title="Notices & circulars" description="Publish institution announcements" onPress={() => router.push("/notices")} />
        <ActionCard icon="book-outline" title="Homework & assignments" description="Publish class-wise assignments and due dates" onPress={() => router.push("/homework")} />
        <ActionCard icon="school-outline" title="Examinations" description="Create exam schedules and manage results" onPress={() => router.push("/examinations")} />
        <ActionCard icon="ribbon-outline" title="Certificates" description="Review and issue institution certificates" onPress={() => router.push("/certificates")} />
        <ActionCard icon="ribbon-outline" title="Scholarships" description="Publish programs and review institution applications" onPress={() => router.push("/scholarships")} />
        <ActionCard icon="bed-outline" title="Hostel operations" description="Review applications, manage rooms and allot beds" onPress={() => router.push("/hostel")} />
      </> : institutionMembership && institutionMembership.role !== "student" ? <>
        {institutionMembership.role === "reviewer" ? <ActionCard icon="calendar-outline" title="My staff leave" description="Submit leave requests and track approval status" onPress={() => router.push("/staff-leave")} /> : null}
        {institutionMembership.role === "reviewer" ? <ActionCard icon="clipboard-outline" title="Class attendance" description="Mark the complete course roster in one save" onPress={() => router.push("/attendance-register")} /> : null}
        <ActionCard icon="checkbox-outline" title="Department tasks" description="View assigned work and submit completed work for approval" onPress={() => router.push("/institution-work")} />
        <ActionCard icon="scan-outline" title="Staff attendance" description="Scan a live QR check-in code or review your check-ins" onPress={() => router.push("/attendance")} />
        <ActionCard icon="megaphone-outline" title="Institution notices" description="Read official circulars and announcements" onPress={() => router.push("/notices")} />
        <ActionCard icon="book-outline" title="Homework & assignments" description="Review class work and due dates" onPress={() => router.push("/homework")} />
        <ActionCard icon="calendar-outline" title="My classes & timetable" description="See assigned classes and schedule" onPress={() => router.push("/my-academics")} />
        <ActionCard icon="school-outline" title="Exams & results" description="View institution examination information" onPress={() => router.push("/my-exams")} />
        <ActionCard icon="ribbon-outline" title="Certificates" description="Request or review institution certificates" onPress={() => router.push("/certificates")} />
        <ActionCard icon="document-text-outline" title="Student document review" description="Track student-authorized institution submissions" onPress={() => router.push("/institution-documents")} />
        <ActionCard icon="flash-outline" title="Universal SmartFill" description="Review your saved details before using forms" onPress={() => router.push("/smartfill")} />
      </> : <>
        <ActionCard icon="checkbox-outline" title="Department tasks & approvals" description="Assign work, update progress and review completed tasks" onPress={() => router.push("/institution-work")} />
        <ActionCard icon="megaphone-outline" title="School notices & circulars" description="Read official announcements from your institution" onPress={() => router.push("/notices")} />
        <ActionCard icon="book-outline" title="Homework & assignments" description="View school assignments and due dates" onPress={() => router.push("/homework")} />
        <ActionCard icon="calendar-outline" title="My classes & timetable" description="See your enrolled courses and weekly class schedule" onPress={() => router.push("/my-academics")} />
        <ActionCard icon="clipboard-outline" title="My attendance" description="View attendance history and course-wise percentage" onPress={() => router.push("/my-attendance")} />
        <ActionCard icon="school-outline" title="My exams & results" description="Register for examinations and view published marks" onPress={() => router.push("/my-exams")} />
        {!institutionMembership ? <ActionCard icon="document-text-outline" title="Apply for school / college admission" description="Submit an admission request and track the institution review" onPress={() => router.push("/admission-apply")} /> : null}
          <ActionCard icon="mail-open-outline" title="Accept staff invitation" description="Join your school as a teacher or staff member" onPress={() => router.push("/staff-invitation")} />
        <ActionCard icon="ribbon-outline" title="Certificates" description="Request and manage school or college certificates" onPress={() => router.push("/certificates")} />
        <ActionCard icon="document-text-outline" title="Submit document to school" description="Share document metadata or authorize a 30-day file preview" onPress={() => router.push("/institution-documents")} />
        <ActionCard icon="flash-outline" title="Universal SmartFill" description="Prepare, edit and review saved details before using forms" onPress={() => router.push("/smartfill")} />
        <ActionCard icon="ribbon-outline" title="Scholarships" description="Official portal guidance and institution application tracking" onPress={() => router.push("/scholarships")} />
        <ActionCard icon="bed-outline" title="Hostel services" description="Apply for accommodation or manage hostel applications and rooms" onPress={() => router.push("/hostel")} />
        <ActionCard icon="folder-open-outline" title="Document vault" description="Your private document space" onPress={() => router.push("/vault")} />
        <ActionCard icon="id-card-outline" title="Identity profile" description="Manage your identity details" onPress={() => router.push("/identity")} />
        <ActionCard icon="scan-outline" title="Staff attendance" description="Start a session or scan a live QR code" onPress={() => router.push("/attendance")} />
        <ActionCard icon="share-social-outline" title="Secure sharing" description="Share only the details you select" onPress={() => router.push("/share")} />
        <ActionCard icon="shield-checkmark-outline" title="Security center" description="Account and device protection" onPress={() => router.push("/security")} />
        <ActionCard icon="information-circle-outline" title="About SecureID" description="Product information, features and account help" onPress={() => router.push("/about")} />
        </>}

        {!institutionWorkspace ? <View style={styles.notice}>
          <Ionicons name="information-circle-outline" size={20} color={colors.warning} />
          <Text style={styles.noticeText}>Your SecureID account is connected. Documents, shares and session controls use authenticated server APIs.</Text>
        </View> : null}
        <Text style={styles.footer}>Secure by design. Built for your control.</Text>
      </ScrollView>

      {!institutionWorkspace ? <View style={styles.tabBar}>
        {tabs.map((tab) => (
          <Pressable key={tab.label} accessibilityRole="button" onPress={() => { setActiveTab(tab.label); router.replace(tab.route); }} style={styles.tab}>
            <Ionicons name={tab.icon} size={21} color={activeTab === tab.label ? colors.accent : colors.muted} />
            <Text style={[styles.tabLabel, activeTab === tab.label && styles.tabLabelActive]}>{tab.label}</Text>
          </Pressable>
        ))}
      </View> : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: { padding: 20, paddingBottom: 28 },
  header: { flexDirection: "row", alignItems: "center", marginBottom: 25 },
  brandMark: { width: 46, height: 46, borderRadius: 15, backgroundColor: colors.accent, alignItems: "center", justifyContent: "center" },
  brandCopy: { marginLeft: 12, flex: 1 },
  brand: { color: colors.text, fontSize: 21, fontWeight: "800", letterSpacing: 0.2 },
  brandSub: { color: colors.muted, fontSize: 9, letterSpacing: 1.1, marginTop: 3, fontWeight: "700" },
  headerButton: { width: 42, height: 42, borderRadius: 14, borderWidth: 1, borderColor: colors.border, alignItems: "center", justifyContent: "center" },
  hero: { backgroundColor: colors.surface, borderRadius: 25, borderWidth: 1, borderColor: colors.border, padding: 23, overflow: "hidden", marginBottom: 28 },
  heroGlow: { position: "absolute", width: 180, height: 180, borderRadius: 90, backgroundColor: "#123f4b", right: -80, top: -75, opacity: 0.8 },
  eyebrow: { color: colors.accent, fontSize: 10, letterSpacing: 1.7, fontWeight: "800", marginBottom: 13 },
  heroTitle: { color: colors.text, fontSize: 34, lineHeight: 40, fontWeight: "800", letterSpacing: -0.8 },
  heroBody: { color: colors.muted, fontSize: 14, lineHeight: 21, marginTop: 12, maxWidth: 285 },
  previewBadge: { alignSelf: "flex-start", flexDirection: "row", alignItems: "center", marginTop: 22, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 10, backgroundColor: "#2b2a22", borderWidth: 1, borderColor: "#645333" },
  statusDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.warning, marginRight: 7 },
  previewText: { color: colors.warning, fontSize: 9, fontWeight: "800", letterSpacing: 0.4 },
  sectionHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 12 },
  sectionTitle: { color: colors.text, fontSize: 18, fontWeight: "800" },
  sectionHint: { color: colors.muted, fontSize: 12 },
  actionCard: { flexDirection: "row", alignItems: "center", backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 17, padding: 14, marginBottom: 10 },
  pressed: { opacity: 0.78, transform: [{ scale: 0.99 }] },
  actionIcon: { width: 46, height: 46, borderRadius: 14, backgroundColor: "#153444", alignItems: "center", justifyContent: "center" },
  actionCopy: { flex: 1, marginLeft: 13, marginRight: 8 },
  actionTitle: { color: colors.text, fontWeight: "700", fontSize: 15 },
  actionDescription: { color: colors.muted, fontSize: 12, marginTop: 4, lineHeight: 17 },
  notice: { flexDirection: "row", alignItems: "flex-start", backgroundColor: "#24251f", borderRadius: 14, borderWidth: 1, borderColor: "#51482c", padding: 13, marginTop: 10 },
  noticeText: { color: "#e8d7a7", fontSize: 12, lineHeight: 18, flex: 1, marginLeft: 9 },
  footer: { textAlign: "center", color: "#637792", fontSize: 11, marginTop: 24, marginBottom: 5 },
  tabBar: { flexDirection: "row", backgroundColor: "#0b1727", borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 11, paddingBottom: 9, paddingHorizontal: 8 },
  tab: { flex: 1, alignItems: "center", gap: 4 },
  tabLabel: { fontSize: 10, color: colors.muted, fontWeight: "600" },
  tabLabelActive: { color: colors.accent },
});
