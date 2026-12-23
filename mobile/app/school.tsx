import { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { colors } from "../src/theme";
import { API_BASE_URL, activateInstitutionStaffAccess, createInstitutionStaffInvitation, getInstitutionStaffAccess, updateInstitutionStaffAccess, type InstitutionStaffAccess } from "../src/api";
import {
  getInstitutionWorkspaceOverview, listInstitutionMemberships,
  getInstitutionStudents, getInstitutionStaff, getInstitutionCourses,
  getInstitutionSections, getInstitutionTimetable, getInstitutionInvoices, createInstitutionTimetableEntry, deleteInstitutionTimetableEntry, createInstitutionCourse, createInstitutionSection, updateInstitutionSection,
  type InstitutionMembership, type InstitutionWorkspaceOverview,
  type InstitutionStudent, type InstitutionStaff, type InstitutionCourse,
  type InstitutionSection, type InstitutionTimetableEntry, type InstitutionInvoice
} from "../src/api";

type Area = "Overview" | "Academic" | "Administration";
type Module = "Overview" | "Students" | "Staff" | "Academics" | "Timetable" | "Finance";
const money = (paise: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format((paise || 0) / 100);

function Metric({ label, value, icon }: { label: string; value: string; icon: keyof typeof Ionicons.glyphMap }) {
  return <View style={styles.metric}><View style={styles.metricIcon}><Ionicons name={icon} size={19} color={colors.accent}/></View><Text style={styles.metricValue}>{value}</Text><Text style={styles.metricLabel}>{label}</Text></View>;
}
function Row({ title, subtitle, trailing }: { title: string; subtitle: string; trailing?: string }) {
  return <View style={styles.dataRow}><View style={styles.dataCopy}><Text style={styles.dataTitle}>{title}</Text><Text style={styles.dataSubtitle}>{subtitle}</Text></View>{trailing ? <Text style={styles.trailing}>{trailing}</Text> : null}</View>;
}
function Empty({ message }: { message: string }) {
  return <View style={styles.empty}><Ionicons name="file-tray-outline" size={26} color={colors.muted}/><Text style={styles.emptyText}>{message}</Text></View>;
}

export default function SchoolWorkspaceScreen() {
  const [busy, setBusy] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [moduleError, setModuleError] = useState("");
  const [membership, setMembership] = useState<InstitutionMembership | null>(null);
  const workspaceLabel = membership?.institutionType === "school" ? "School" : membership?.institutionType === "university" ? "University" : "College";
  const [overview, setOverview] = useState<InstitutionWorkspaceOverview | null>(null);
  const [area, setArea] = useState<Area>("Overview");
  const [selected, setSelected] = useState<Module>("Overview");
  const [students, setStudents] = useState<InstitutionStudent[]>([]);
  const [staff, setStaff] = useState<InstitutionStaff[]>([]);
  const [courses, setCourses] = useState<InstitutionCourse[]>([]);
  const [sections, setSections] = useState<InstitutionSection[]>([]);
  const [timetable, setTimetable] = useState<InstitutionTimetableEntry[]>([]);
  const [invoices, setInvoices] = useState<InstitutionInvoice[]>([]);
  const [staffAccess, setStaffAccess] = useState<InstitutionStaffAccess[]>([]);
  const [staffEmail, setStaffEmail] = useState("");
  const [staffAccessBusy, setStaffAccessBusy] = useState(false);
  const [staffInviteLink, setStaffInviteLink] = useState("");
  const [timetableBusy, setTimetableBusy] = useState(false);
  const [academicBusy, setAcademicBusy] = useState(false);
  const [courseDraft, setCourseDraft] = useState({ courseCode: "", title: "", department: "", academicYear: "2026-2027" });
  const [sectionDraft, setSectionDraft] = useState({ courseId: "", sectionCode: "", sectionName: "", capacity: "" });
  const [timetableDraft, setTimetableDraft] = useState({ courseId: "", weekday: 1, startsAt: "09:00", endsAt: "10:00", room: "", staffId: "" });

  const load = useCallback(async (quiet = false) => {
    if (quiet) setRefreshing(true); else setBusy(true);
    setError(""); setModuleError("");
    try {
      const result = await listInstitutionMemberships();
      const admin = (result.memberships || []).find((item) => item.status === "active" && item.role === "institution_admin");
      if (!admin) throw new Error("No active institution administrator membership was found. Ask the platform owner to verify the school administrator membership.");
      setMembership(admin);
      const data = await getInstitutionWorkspaceOverview(admin.institutionId);
      setOverview(data);
      const tasks = await Promise.allSettled([
        getInstitutionStudents(admin.institutionId), getInstitutionStaff(admin.institutionId),
        getInstitutionCourses(admin.institutionId), getInstitutionSections(admin.institutionId),
        getInstitutionTimetable(admin.institutionId), getInstitutionInvoices(admin.institutionId), getInstitutionStaffAccess(admin.institutionId)
      ]);
      const setters = [setStudents, setStaff, setCourses, setSections, setTimetable, setInvoices, setStaffAccess] as const;
      const labels = ["Student directory", "Staff directory", "Academics", "Sections", "Timetable", "Finance", "Teacher / Staff app access"];
      const failed: string[] = [];
      tasks.forEach((task, index) => {
        if (task.status === "fulfilled") setters[index](task.value as never);
        else failed.push(labels[index]);
      });
      if (failed.length) setModuleError("Some modules are unavailable for this institution or subscription: " + failed.join(", ") + ". Other available modules remain usable.");
    } catch (e: any) {
      setError(e?.message || "The school workspace could not be loaded. Please try again.");
    } finally {
      setBusy(false); setRefreshing(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const modules = useMemo(() => area === "Academic"
    ? [{ key: "Students" as Module, label: "Students", icon: "people-outline" as const, count: students.length }, { key: "Academics" as Module, label: "Classes & subjects", icon: "book-outline" as const, count: courses.length }, { key: "Timetable" as Module, label: "Timetable & sections", icon: "calendar-outline" as const, count: timetable.length + sections.length }]
    : area === "Administration"
      ? [{ key: "Staff" as Module, label: "Staff directory", icon: "briefcase-outline" as const, count: staff.length }, { key: "Finance" as Module, label: "Fees & finance", icon: "wallet-outline" as const, count: invoices.length }]
      : [], [area, students.length, courses.length, timetable.length, sections.length, staff.length, invoices.length]);

  const activateStaff = async () => {
    const email = staffEmail.trim().toLowerCase();
    if (!membership || !email) return;
    setStaffAccessBusy(true); setModuleError("");
    try {
      const result = await activateInstitutionStaffAccess(membership.institutionId, email);
      setStaffAccess((current) => [...current.filter((item) => item.userId !== result.staff.userId), result.staff].sort((a,b) => a.email.localeCompare(b.email)));
      setStaffEmail("");
    } catch (e: any) {
      setModuleError(e?.message || "Teacher / staff access could not be activated.");
    } finally { setStaffAccessBusy(false); }
  };
  const inviteStaff = async () => {
    const email = staffEmail.trim().toLowerCase();
    if (!membership || !email) return;
    setStaffAccessBusy(true); setModuleError(""); setStaffInviteLink("");
    try {
      const result = await createInstitutionStaffInvitation(membership.institutionId, email);
      setStaffInviteLink(API_BASE_URL + result.invitation.acceptancePath);
      setStaffEmail("");
    } catch (e: any) {
      setModuleError(e?.message || "Staff invitation could not be created.");
    } finally { setStaffAccessBusy(false); }
  };
  const changeStaffAccess = async (item: InstitutionStaffAccess) => {
    if (!membership) return;
    const status = item.status === "active" ? "suspended" : "active";
    setStaffAccessBusy(true); setModuleError("");
    try {
      await updateInstitutionStaffAccess(membership.institutionId, item.membershipId, status);
      setStaffAccess((current) => current.map((row) => row.membershipId === item.membershipId ? { ...row, status } : row));
    } catch (e: any) {
      setModuleError(e?.message || "Teacher / staff access could not be updated.");
    } finally { setStaffAccessBusy(false); }
  };

  const saveCourse = async () => {
    if (!membership) return;
    const courseCode = courseDraft.courseCode.trim().toUpperCase();
    const title = courseDraft.title.trim();
    if (!/^[A-Z0-9_-]{2,30}$/.test(courseCode) || title.length < 2 || !/^20\d{2}-20\d{2}$/.test(courseDraft.academicYear.trim())) {
      setModuleError("Enter a valid class code, class/subject name and academic year (e.g. 2026-2027).");
      return;
    }
    setAcademicBusy(true); setModuleError("");
    try {
      await createInstitutionCourse(membership.institutionId, { ...courseDraft, courseCode, title, department: courseDraft.department.trim(), academicYear: courseDraft.academicYear.trim() });
      setCourses(await getInstitutionCourses(membership.institutionId));
      setCourseDraft({ courseCode: "", title: "", department: "", academicYear: courseDraft.academicYear });
    } catch (e: any) { setModuleError(e?.message || "Class or subject could not be created."); }
    finally { setAcademicBusy(false); }
  };
  const saveSection = async () => {
    if (!membership || !sectionDraft.courseId) return;
    const capacity = sectionDraft.capacity.trim() ? Number(sectionDraft.capacity) : undefined;
    if (!/^[A-Z0-9_-]{1,24}$/.test(sectionDraft.sectionCode.trim().toUpperCase()) || !sectionDraft.sectionName.trim() || (capacity !== undefined && (!Number.isSafeInteger(capacity) || capacity < 1 || capacity > 10000))) {
      setModuleError("Enter a valid section code, name and optional capacity.");
      return;
    }
    setAcademicBusy(true); setModuleError("");
    try {
      await createInstitutionSection(membership.institutionId, { courseId: sectionDraft.courseId, sectionCode: sectionDraft.sectionCode.trim().toUpperCase(), sectionName: sectionDraft.sectionName.trim(), capacity });
      setSections(await getInstitutionSections(membership.institutionId));
      setSectionDraft(current => ({ ...current, sectionCode: "", sectionName: "", capacity: "" }));
    } catch (e: any) { setModuleError(e?.message || "Class section could not be created."); }
    finally { setAcademicBusy(false); }
  };
  const toggleSection = async (section: InstitutionSection) => {
    if (!membership) return;
    setAcademicBusy(true); setModuleError("");
    try {
      const result = await updateInstitutionSection(membership.institutionId, section.id, { status: section.status === "active" ? "inactive" : "active", capacity: section.capacity });
      setSections(current => current.map(item => item.id === section.id ? { ...item, status: result.status, capacity: result.capacity, enrolledCount: result.enrolledCount } : item));
    } catch (e: any) { setModuleError(e?.message || "Section status could not be updated."); }
    finally { setAcademicBusy(false); }
  };

  const saveTimetable = async () => {
    if (!membership || !timetableDraft.courseId) return;
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(timetableDraft.startsAt) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(timetableDraft.endsAt) || timetableDraft.startsAt >= timetableDraft.endsAt) {
      setModuleError("Enter a valid time range. End time must be after start time.");
      return;
    }
    setTimetableBusy(true); setModuleError("");
    try {
      await createInstitutionTimetableEntry(membership.institutionId, { ...timetableDraft, room: timetableDraft.room.trim(), staffId: timetableDraft.staffId || undefined });
      const updated = await getInstitutionTimetable(membership.institutionId);
      setTimetable(updated);
      setTimetableDraft(current => ({ ...current, startsAt: "09:00", endsAt: "10:00", room: "" }));
    } catch (e: any) {
      setModuleError(e?.message || "Timetable entry could not be saved.");
    } finally { setTimetableBusy(false); }
  };
  const removeTimetableEntry = (entry: InstitutionTimetableEntry) => {
    Alert.alert("Delete timetable entry?", entry.courseTitle + " · " + entry.startsAt + "–" + entry.endsAt, [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: async () => {
        if (!membership) return;
        setTimetableBusy(true); setModuleError("");
        try {
          await deleteInstitutionTimetableEntry(membership.institutionId, entry.id);
          setTimetable(current => current.filter(item => item.id !== entry.id));
        } catch (e: any) { setModuleError(e?.message || "Timetable entry could not be deleted."); }
        finally { setTimetableBusy(false); }
      } },
    ]);
  };
  const chooseArea = (next: Area) => { setArea(next); setSelected(next === "Overview" ? "Overview" : next === "Academic" ? "Students" : "Staff"); };
  const heading = selected === "Students" ? "Student directory" : selected === "Staff" ? "Staff directory" : selected === "Academics" ? "Classes & subjects" : selected === "Timetable" ? "Timetable & sections" : selected === "Finance" ? "Fees & finance" : `${workspaceLabel} overview`;

  return <SafeAreaView style={styles.safe}>
    <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} tintColor={colors.accent}/>}>
      <Pressable onPress={() => router.back()} style={styles.back}><Ionicons name="arrow-back" size={20} color={colors.text}/><Text style={styles.backText}>Back to SecureID</Text></Pressable>
      <View style={styles.heading}><Text style={styles.eyebrow}>SECUREID · INSTITUTION</Text><Text style={styles.title}>{workspaceLabel} workspace</Text><Text style={styles.subtitle}>Academic and administrative operations in one place.</Text></View>
      {busy ? <View style={styles.loading}><ActivityIndicator color={colors.accent}/><Text style={styles.muted}>Loading school data securely…</Text></View> : null}
      {!busy && error ? <View style={styles.notice}><Ionicons name="alert-circle-outline" size={22} color={colors.warning}/><Text style={styles.noticeText}>{error}</Text><Pressable onPress={() => load()} style={styles.retry}><Text style={styles.retryText}>Try again</Text></Pressable></View> : null}
      {!busy && !error && membership && overview ? <>
        <View style={styles.schoolCard}><View style={styles.schoolIcon}><Ionicons name="school" size={25} color={colors.accent}/></View><View style={{flex:1}}><Text style={styles.schoolName}>{membership.institutionName}</Text><Text style={styles.role}>Institution administrator</Text></View><View style={styles.activeDot}/></View>
        <View style={styles.areaTabs}>
          {(["Overview", "Academic", "Administration"] as Area[]).map(item => <Pressable key={item} onPress={() => chooseArea(item)} style={[styles.areaTab, area === item && styles.areaTabActive]}><Text style={[styles.areaText, area === item && styles.areaTextActive]}>{item}</Text></Pressable>)}
        </View>
        {area === "Overview" ? <>
          <Text style={styles.sectionTitle}>{workspaceLabel} at a glance</Text>
          <View style={styles.grid}>
            <Metric label="Students" value={overview.students.toLocaleString("en-IN")} icon="people-outline"/>
            <Metric label="Staff members" value={overview.staff.toLocaleString("en-IN")} icon="briefcase-outline"/>
            <Metric label="Classes / courses" value={overview.courses.toLocaleString("en-IN")} icon="book-outline"/>
            <Metric label="Fees collected" value={money(overview.collectedPaise)} icon="wallet-outline"/>
          </View>
          <View style={styles.summaryCard}><Text style={styles.summaryTitle}>Finance snapshot</Text><View style={styles.financeLine}><Text style={styles.financeLabel}>Total billed</Text><Text style={styles.financeValue}>{money(overview.billedPaise)}</Text></View><View style={styles.financeLine}><Text style={styles.financeLabel}>Invoices</Text><Text style={styles.financeValue}>{overview.invoices.toLocaleString("en-IN")}</Text></View></View>
          <Text style={styles.sectionTitle}>Workspace areas</Text>
          <Pressable style={styles.areaCard} onPress={() => chooseArea("Academic")}><View style={styles.areaIcon}><Ionicons name="book-outline" size={22} color={colors.accent}/></View><View style={{flex:1}}><Text style={styles.areaCardTitle}>Academic</Text><Text style={styles.areaCardSub}>Students, classes, subjects, sections and timetable</Text></View><Ionicons name="chevron-forward" color={colors.muted} size={19}/></Pressable>
          <Pressable style={styles.areaCard} onPress={() => router.push("/attendance-register")}><View style={styles.areaIcon}><Ionicons name="clipboard-outline" size={22} color={colors.accent}/></View><View style={{flex:1}}><Text style={styles.areaCardTitle}>Student attendance</Text><Text style={styles.areaCardSub}>Mark present, absent, late or excused for enrolled students</Text></View><Ionicons name="chevron-forward" color={colors.muted} size={19}/></Pressable>
          <Pressable style={styles.areaCard} onPress={() => router.push("/enrollments")}><View style={styles.areaIcon}><Ionicons name="person-add-outline" size={22} color={colors.accent}/></View><View style={{flex:1}}><Text style={styles.areaCardTitle}>Course enrollment</Text><Text style={styles.areaCardSub}>Assign approved students to classes and sections</Text></View><Ionicons name="chevron-forward" color={colors.muted} size={19}/></Pressable>
          <Pressable style={styles.areaCard} onPress={() => chooseArea("Administration")}><View style={styles.areaIcon}><Ionicons name="settings-outline" size={22} color={colors.accent}/></View><View style={{flex:1}}><Text style={styles.areaCardTitle}>Administration</Text><Text style={styles.areaCardSub}>Staff directory and finance overview</Text></View><Ionicons name="chevron-forward" color={colors.muted} size={19}/></Pressable>
          <Pressable style={styles.areaCard} onPress={() => router.push("/admissions")}><View style={styles.areaIcon}><Ionicons name="document-text-outline" size={22} color={colors.accent}/></View><View style={{flex:1}}><Text style={styles.areaCardTitle}>Admission requests</Text><Text style={styles.areaCardSub}>Review applications and approve student enrollment</Text></View><Ionicons name="chevron-forward" color={colors.muted} size={19}/></Pressable>
          <Pressable style={styles.areaCard} onPress={() => router.push("/examinations")}><View style={styles.areaIcon}><Ionicons name="school-outline" size={22} color={colors.accent}/></View><View style={{flex:1}}><Text style={styles.areaCardTitle}>Examination management</Text><Text style={styles.areaCardSub}>Create exam schedules, add subjects and manage exam stages</Text></View><Ionicons name="chevron-forward" color={colors.muted} size={19}/></Pressable>
          <Pressable style={styles.areaCard} onPress={() => router.push("/homework")}><View style={styles.areaIcon}><Ionicons name="book-outline" size={22} color={colors.accent}/></View><View style={{flex:1}}><Text style={styles.areaCardTitle}>Homework & assignments</Text><Text style={styles.areaCardSub}>Publish class-wise homework with subject instructions and due dates</Text></View><Ionicons name="chevron-forward" color={colors.muted} size={19}/></Pressable>
          <Pressable style={styles.areaCard} onPress={() => router.push("/notices")}><View style={styles.areaIcon}><Ionicons name="megaphone-outline" size={22} color={colors.accent}/></View><View style={{flex:1}}><Text style={styles.areaCardTitle}>Notices & circulars</Text><Text style={styles.areaCardSub}>Publish school announcements for students, staff or everyone</Text></View><Ionicons name="chevron-forward" color={colors.muted} size={19}/></Pressable>
          <Pressable style={styles.areaCard} onPress={() => router.push("/attendance")}><View style={styles.areaIcon}><Ionicons name="qr-code-outline" size={22} color={colors.accent}/></View><View style={{flex:1}}><Text style={styles.areaCardTitle}>Staff attendance</Text><Text style={styles.areaCardSub}>Start a supervised QR check-in session or scan a staff attendance code</Text></View><Ionicons name="chevron-forward" color={colors.muted} size={19}/></Pressable>
        </> : <>
          <View style={styles.moduleHeading}><View><Text style={styles.sectionTitle}>{area}</Text><Text style={styles.muted}>Live school records · manage daily workflows</Text></View><Text style={styles.count}>{modules.reduce((sum, item) => sum + item.count, 0).toLocaleString("en-IN")} records</Text></View>
          <View style={styles.moduleGrid}>{modules.map(item => <Pressable key={item.key} onPress={() => setSelected(item.key)} style={[styles.moduleCard, selected === item.key && styles.moduleCardActive]}><Ionicons name={item.icon} size={21} color={colors.accent}/><Text style={styles.moduleLabel}>{item.label}</Text><Text style={styles.moduleCount}>{item.count.toLocaleString("en-IN")} records</Text></Pressable>)}</View>
          {area === "Academic" ? <>
            <Text style={styles.listTitle}>Academic operations</Text>
            <Pressable style={styles.attendanceShortcut} onPress={() => router.push("/attendance-register")}><View style={styles.areaIcon}><Ionicons name="clipboard-outline" size={21} color={colors.accent}/></View><View style={{flex:1}}><Text style={styles.areaCardTitle}>Student attendance register</Text><Text style={styles.areaCardSub}>Record and review daily class attendance</Text></View><Ionicons name="arrow-forward" size={18} color={colors.accent}/></Pressable>
            <Pressable style={styles.attendanceShortcut} onPress={() => router.push("/enrollments")}><View style={styles.areaIcon}><Ionicons name="person-add-outline" size={21} color={colors.accent}/></View><View style={{flex:1}}><Text style={styles.areaCardTitle}>Admissions & class enrollment</Text><Text style={styles.areaCardSub}>Review admission requests and assign students</Text></View><Ionicons name="arrow-forward" size={18} color={colors.accent}/></Pressable>
            <Pressable style={styles.attendanceShortcut} onPress={() => router.push("/examinations")}><View style={styles.areaIcon}><Ionicons name="school-outline" size={21} color={colors.accent}/></View><View style={{flex:1}}><Text style={styles.areaCardTitle}>Examinations & results</Text><Text style={styles.areaCardSub}>Schedule exams, subjects and publish marks</Text></View><Ionicons name="arrow-forward" size={18} color={colors.accent}/></Pressable>
            <Pressable style={styles.attendanceShortcut} onPress={() => router.push("/homework")}><View style={styles.areaIcon}><Ionicons name="book-outline" size={21} color={colors.accent}/></View><View style={{flex:1}}><Text style={styles.areaCardTitle}>Homework & assignments</Text><Text style={styles.areaCardSub}>Publish class-wise work and due dates</Text></View><Ionicons name="arrow-forward" size={18} color={colors.accent}/></Pressable>
          </> : null}
          {area === "Administration" ? <>
            <Text style={styles.listTitle}>Administration operations</Text>
            <Pressable style={styles.attendanceShortcut} onPress={() => router.push("/admissions")}><View style={styles.areaIcon}><Ionicons name="person-add-outline" size={21} color={colors.accent}/></View><View style={{flex:1}}><Text style={styles.areaCardTitle}>Admission requests</Text><Text style={styles.areaCardSub}>Review, approve or reject applications</Text></View><Ionicons name="arrow-forward" size={18} color={colors.accent}/></Pressable>
            <Pressable style={styles.attendanceShortcut} onPress={() => router.push("/certificates")}><View style={styles.areaIcon}><Ionicons name="ribbon-outline" size={21} color={colors.accent}/></View><View style={{flex:1}}><Text style={styles.areaCardTitle}>Certificates</Text><Text style={styles.areaCardSub}>Review requests and issue school certificates</Text></View><Ionicons name="arrow-forward" size={18} color={colors.accent}/></Pressable>
            <Pressable style={styles.attendanceShortcut} onPress={() => router.push("/notices")}><View style={styles.areaIcon}><Ionicons name="megaphone-outline" size={21} color={colors.accent}/></View><View style={{flex:1}}><Text style={styles.areaCardTitle}>Notices & circulars</Text><Text style={styles.areaCardSub}>Publish announcements for students and staff</Text></View><Ionicons name="arrow-forward" size={18} color={colors.accent}/></Pressable>
            <Pressable style={styles.attendanceShortcut} onPress={() => router.push("/attendance")}><View style={styles.areaIcon}><Ionicons name="qr-code-outline" size={21} color={colors.accent}/></View><View style={{flex:1}}><Text style={styles.areaCardTitle}>Staff attendance</Text><Text style={styles.areaCardSub}>Manage QR check-in sessions and attendance</Text></View><Ionicons name="arrow-forward" size={18} color={colors.accent}/></Pressable>
          </> : null}
          <View style={styles.listCard}><Text style={styles.listTitle}>{heading}</Text>
            {selected === "Students" ? students.length ? students.slice(0,100).map(item => <Pressable key={item.userId} accessibilityRole="button" onPress={() => router.push({ pathname: "/student-details", params: { institutionId: membership.institutionId, studentUserId: item.userId, studentEmail: item.email, studentNumber: item.studentNumber || "" } })}><Row title={item.email} subtitle={[item.studentNumber, item.program, item.academicYear].filter(Boolean).join(" · ") || "Open student profile · guardian contacts & history"} trailing={item.status}/></Pressable>) : <Empty message="No student records are available yet."/> : null}
            {selected === "Staff" ? staff.length ? staff.slice(0,100).map(item => <Row key={item.id} title={item.fullName} subtitle={[item.designation, item.department, item.email].filter(Boolean).join(" · ") || "Staff member"} trailing={item.status}/> ) : <Empty message="No staff records are available yet."/> : null}
            {selected === "Academics" ? <>
              <View style={styles.timetableForm}>
                <Text style={styles.formHeading}>Create class or subject</Text>
                <Text style={styles.formLabel}>Class / subject name</Text>
                <TextInput accessibilityLabel="Class or subject name" value={courseDraft.title} onChangeText={value => setCourseDraft(current => ({ ...current, title: value }))} placeholder="e.g. Class 1 or Mathematics" placeholderTextColor={colors.muted} style={styles.staffInput} editable={!academicBusy}/>
                <View style={styles.timeRow}>
                  <View style={styles.timeField}><Text style={styles.formLabel}>Class code</Text><TextInput accessibilityLabel="Class code" autoCapitalize="characters" value={courseDraft.courseCode} onChangeText={value => setCourseDraft(current => ({ ...current, courseCode: value }))} placeholder="CLASS-1" placeholderTextColor={colors.muted} style={styles.staffInput} editable={!academicBusy}/></View>
                  <View style={styles.timeField}><Text style={styles.formLabel}>Academic year</Text><TextInput accessibilityLabel="Academic year" value={courseDraft.academicYear} onChangeText={value => setCourseDraft(current => ({ ...current, academicYear: value }))} placeholder="2026-2027" placeholderTextColor={colors.muted} style={styles.staffInput} editable={!academicBusy}/></View>
                </View>
                <Text style={styles.formLabel}>Department / group (optional)</Text>
                <TextInput accessibilityLabel="Department or group" value={courseDraft.department} onChangeText={value => setCourseDraft(current => ({ ...current, department: value }))} placeholder="Primary / Middle school" placeholderTextColor={colors.muted} style={styles.staffInput} editable={!academicBusy}/>
                <Pressable accessibilityRole="button" disabled={academicBusy || !courseDraft.title.trim() || !courseDraft.courseCode.trim()} onPress={saveCourse} style={[styles.staffAction, (academicBusy || !courseDraft.title.trim() || !courseDraft.courseCode.trim()) && styles.staffActionDisabled]}><Text style={styles.staffActionText}>{academicBusy ? "Saving…" : "Create class / subject"}</Text></Pressable>
              </View>
              <View style={styles.timetableForm}>
                <Text style={styles.formHeading}>Create class section</Text>
                <Text style={styles.formLabel}>Choose class / subject</Text>
                <View style={styles.choiceWrap}>{courses.map(course => <Pressable key={course.id} disabled={academicBusy} onPress={() => setSectionDraft(current => ({ ...current, courseId: course.id }))} style={[styles.choiceChip, sectionDraft.courseId === course.id && styles.choiceChipActive]}><Text style={[styles.choiceText, sectionDraft.courseId === course.id && styles.choiceTextActive]}>{course.courseCode} · {course.title}</Text></Pressable>)}</View>
                <View style={styles.timeRow}>
                  <View style={styles.timeField}><Text style={styles.formLabel}>Section code</Text><TextInput accessibilityLabel="Section code" autoCapitalize="characters" value={sectionDraft.sectionCode} onChangeText={value => setSectionDraft(current => ({ ...current, sectionCode: value }))} placeholder="A" placeholderTextColor={colors.muted} style={styles.staffInput} editable={!academicBusy}/></View>
                  <View style={styles.timeField}><Text style={styles.formLabel}>Capacity</Text><TextInput accessibilityLabel="Section capacity" keyboardType="number-pad" value={sectionDraft.capacity} onChangeText={value => setSectionDraft(current => ({ ...current, capacity: value }))} placeholder="Optional" placeholderTextColor={colors.muted} style={styles.staffInput} editable={!academicBusy}/></View>
                </View>
                <Text style={styles.formLabel}>Section name</Text>
                <TextInput accessibilityLabel="Section name" value={sectionDraft.sectionName} onChangeText={value => setSectionDraft(current => ({ ...current, sectionName: value }))} placeholder="e.g. Section A / Morning shift" placeholderTextColor={colors.muted} style={styles.staffInput} editable={!academicBusy}/>
                <Pressable accessibilityRole="button" disabled={academicBusy || !sectionDraft.courseId || !sectionDraft.sectionCode.trim() || !sectionDraft.sectionName.trim()} onPress={saveSection} style={[styles.staffAction, (academicBusy || !sectionDraft.courseId || !sectionDraft.sectionCode.trim() || !sectionDraft.sectionName.trim()) && styles.staffActionDisabled]}><Text style={styles.staffActionText}>{academicBusy ? "Saving…" : "Create section"}</Text></Pressable>
              </View>
              <Text style={styles.listTitle}>Classes and subjects · {courses.length}</Text>
              {courses.length ? courses.map(item => <View key={item.id} style={styles.timetableEntry}><View style={{flex:1}}><Text style={styles.dataTitle}>{item.title}</Text><Text style={styles.dataSubtitle}>{[item.courseCode,item.department,item.academicYear].filter(Boolean).join(" · ")}</Text></View></View>) : <Empty message="No classes or subjects yet. Create the first one above."/>}
              <Text style={styles.listTitle}>Sections · {sections.length}</Text>
              {sections.length ? sections.map(item => <View key={item.id} style={styles.timetableEntry}><View style={{flex:1}}><Text style={styles.dataTitle}>{item.courseCode} · {item.sectionCode} — {item.sectionName}</Text><Text style={styles.dataSubtitle}>{item.enrolledCount}{item.capacity ? "/" + item.capacity : ""} students · {item.status}</Text></View><Pressable accessibilityRole="button" disabled={academicBusy} onPress={() => toggleSection(item)} style={styles.deleteTimetable}><Text style={styles.staffStatusText}>{item.status === "active" ? "Pause" : "Activate"}</Text></Pressable></View>) : <Empty message="No sections yet. Create a section after adding a class."/>}
              <Pressable accessibilityRole="button" onPress={() => router.push("/enrollments")} style={styles.attendanceShortcut}><View style={styles.areaIcon}><Ionicons name="person-add-outline" size={21} color={colors.accent}/></View><View style={{flex:1}}><Text style={styles.areaCardTitle}>Enroll students into classes</Text><Text style={styles.areaCardSub}>Assign approved students to a class and section</Text></View><Ionicons name="arrow-forward" size={18} color={colors.accent}/></Pressable>
            </> : null}
            {selected === "Timetable" ? <>
              <View style={styles.timetableForm}>
                <Text style={styles.formHeading}>Add a class to the weekly timetable</Text>
                <Text style={styles.formLabel}>Class / subject</Text>
                <View style={styles.choiceWrap}>{courses.map(course => <Pressable key={course.id} disabled={timetableBusy} onPress={() => setTimetableDraft(current => ({ ...current, courseId: course.id }))} style={[styles.choiceChip, timetableDraft.courseId === course.id && styles.choiceChipActive]}><Text style={[styles.choiceText, timetableDraft.courseId === course.id && styles.choiceTextActive]}>{course.courseCode} · {course.title}</Text></Pressable>)}</View>
                <Text style={styles.formLabel}>Day</Text>
                <View style={styles.dayWrap}>{["Mon","Tue","Wed","Thu","Fri","Sat","Sun"].map((day,index) => <Pressable key={day} disabled={timetableBusy} onPress={() => setTimetableDraft(current => ({ ...current, weekday: index + 1 }))} style={[styles.dayChip, timetableDraft.weekday === index + 1 && styles.choiceChipActive]}><Text style={[styles.choiceText, timetableDraft.weekday === index + 1 && styles.choiceTextActive]}>{day}</Text></Pressable>)}</View>
                <View style={styles.timeRow}>
                  <View style={styles.timeField}><Text style={styles.formLabel}>Start (24-hour)</Text><TextInput accessibilityLabel="Class start time" value={timetableDraft.startsAt} onChangeText={value => setTimetableDraft(current => ({ ...current, startsAt: value }))} placeholder="09:00" placeholderTextColor={colors.muted} style={styles.staffInput} editable={!timetableBusy}/></View>
                  <View style={styles.timeField}><Text style={styles.formLabel}>End (24-hour)</Text><TextInput accessibilityLabel="Class end time" value={timetableDraft.endsAt} onChangeText={value => setTimetableDraft(current => ({ ...current, endsAt: value }))} placeholder="10:00" placeholderTextColor={colors.muted} style={styles.staffInput} editable={!timetableBusy}/></View>
                </View>
                <Text style={styles.formLabel}>Room / venue (optional)</Text>
                <TextInput accessibilityLabel="Class room or venue" value={timetableDraft.room} onChangeText={value => setTimetableDraft(current => ({ ...current, room: value }))} placeholder="e.g. Room 2" placeholderTextColor={colors.muted} style={styles.staffInput} editable={!timetableBusy}/>
                <Text style={styles.formLabel}>Teacher (optional)</Text>
                <View style={styles.choiceWrap}><Pressable disabled={timetableBusy} onPress={() => setTimetableDraft(current => ({ ...current, staffId: "" }))} style={[styles.choiceChip, !timetableDraft.staffId && styles.choiceChipActive]}><Text style={[styles.choiceText, !timetableDraft.staffId && styles.choiceTextActive]}>Not assigned</Text></Pressable>{staff.filter(person => person.status === "active").map(person => <Pressable key={person.id} disabled={timetableBusy} onPress={() => setTimetableDraft(current => ({ ...current, staffId: person.id }))} style={[styles.choiceChip, timetableDraft.staffId === person.id && styles.choiceChipActive]}><Text style={[styles.choiceText, timetableDraft.staffId === person.id && styles.choiceTextActive]}>{person.fullName}</Text></Pressable>)}</View>
                <Pressable accessibilityRole="button" disabled={timetableBusy || !timetableDraft.courseId} onPress={saveTimetable} style={[styles.staffAction, (timetableBusy || !timetableDraft.courseId) && styles.staffActionDisabled]}><Text style={styles.staffActionText}>{timetableBusy ? "Saving…" : "Add timetable entry"}</Text></Pressable>
                {!courses.length ? <Text style={styles.dataSubtitle}>Create a class or subject first, then add it to the timetable.</Text> : null}
              </View>
              <Text style={styles.listTitle}>Weekly schedule · {timetable.length} classes</Text>
              {sections.map(item => <Row key={item.id} title={item.sectionName} subtitle={item.courseTitle + " · " + item.sectionCode} trailing={item.enrolledCount + (item.capacity ? "/" + item.capacity : "")}/>)}
              {timetable.length ? timetable.slice().sort((a,b) => a.weekday-b.weekday || a.startsAt.localeCompare(b.startsAt)).map(item => <View key={item.id} style={styles.timetableEntry}><View style={{flex:1}}><Text style={styles.dataTitle}>{["","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"][item.weekday]} · {item.startsAt}–{item.endsAt}</Text><Text style={styles.dataSubtitle}>{item.courseCode} · {item.courseTitle}{item.room ? " · " + item.room : ""}{item.staffName ? " · " + item.staffName : ""}</Text></View><Pressable accessibilityRole="button" disabled={timetableBusy} onPress={() => removeTimetableEntry(item)} style={styles.deleteTimetable}><Ionicons name="trash-outline" size={17} color={colors.warning}/></Pressable></View>) : <Empty message="No timetable entries yet. Add the first class above."/>}
            </> : null}
            {selected === "Finance" ? invoices.length ? invoices.slice(0,100).map(item => <Row key={item.id} title={item.studentEmail} subtitle={item.feeHead + " · " + (item.dueDate || "No due date")} trailing={money(item.amountPaise)}/> ) : <Empty message="No fee invoices are available yet."/> : null}
          </View>
          {selected === "Staff" ? <View style={styles.listCard}>
            <Text style={styles.listTitle}>Teacher / Staff app access</Text>
            <Text style={styles.muted}>Link a verified SecureID account so teachers and staff can use the mobile QR attendance scanner.</Text>
            <TextInput
              accessibilityLabel="Verified SecureID staff email"
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              placeholder="teacher@example.com"
              placeholderTextColor={colors.muted}
              value={staffEmail}
              onChangeText={setStaffEmail}
              editable={!staffAccessBusy}
              style={styles.staffInput}
            />
            <Pressable accessibilityRole="button" disabled={staffAccessBusy || !staffEmail.trim()} onPress={inviteStaff} style={[styles.staffAction, (staffAccessBusy || !staffEmail.trim()) && styles.staffActionDisabled]}>
              <Text style={styles.staffActionText}>{staffAccessBusy ? "Please wait…" : "Invite new staff member"}</Text>
            </Pressable>
            {staffInviteLink ? <Text selectable style={styles.dataSubtitle}>Share this one-time invitation link with the teacher: {staffInviteLink}</Text> : null}
            <Pressable accessibilityRole="button" disabled={staffAccessBusy || !staffEmail.trim()} onPress={activateStaff} style={[styles.staffAction, (staffAccessBusy || !staffEmail.trim()) && styles.staffActionDisabled]}>
              <Text style={styles.staffActionText}>{staffAccessBusy ? "Please wait…" : "Activate teacher / staff access"}</Text>
            </Pressable>
            {staffAccess.length ? staffAccess.map((item) => <View key={item.membershipId} style={styles.staffAccessRow}>
              <View style={{flex:1}}><Text style={styles.dataTitle}>{item.email}</Text><Text style={styles.dataSubtitle}>{item.status === "active" ? "Mobile attendance access active" : "Access suspended"}</Text></View>
              <Pressable accessibilityRole="button" disabled={staffAccessBusy} onPress={() => changeStaffAccess(item)} style={styles.staffStatusButton}><Text style={styles.staffStatusText}>{item.status === "active" ? "Suspend" : "Restore"}</Text></Pressable>
            </View>) : <Empty message="No teacher or staff app accounts are linked yet."/>}
          </View> : null}
          {moduleError ? <View style={styles.softNotice}><Ionicons name="information-circle-outline" size={18} color={colors.warning}/><Text style={styles.softNoticeText}>{moduleError}</Text></View> : null}
          <Text style={styles.readOnlyNote}>Mobile Academic now supports class and subject creation, section management, student enrollment and timetable scheduling. Admission decisions remain in Admission requests.</Text>
        </>}
      </> : null}
    </ScrollView>
  </SafeAreaView>;
}

const styles=StyleSheet.create({
 safe:{flex:1,backgroundColor:colors.background},content:{padding:18,paddingBottom:40},
 back:{flexDirection:"row",alignItems:"center",gap:8,paddingVertical:8},backText:{color:colors.text,fontSize:13,fontWeight:"700"},
 heading:{marginTop:20,marginBottom:18},eyebrow:{color:colors.accent,fontSize:10,fontWeight:"800",letterSpacing:1.5},title:{color:colors.text,fontSize:28,fontWeight:"900",marginTop:7},subtitle:{color:colors.muted,fontSize:13,marginTop:6,lineHeight:19},
 loading:{padding:25,alignItems:"center",gap:12},muted:{color:colors.muted,fontSize:12},
 schoolCard:{flexDirection:"row",alignItems:"center",gap:13,padding:15,borderRadius:18,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border,marginBottom:16},
 schoolIcon:{width:46,height:46,borderRadius:14,backgroundColor:"#153444",alignItems:"center",justifyContent:"center"},schoolName:{color:colors.text,fontSize:15,fontWeight:"800"},role:{color:colors.muted,fontSize:11,marginTop:4,textTransform:"capitalize"},activeDot:{width:9,height:9,borderRadius:5,backgroundColor:"#39c99a"},
 areaTabs:{flexDirection:"row",padding:4,borderRadius:14,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border,marginBottom:19},areaTab:{flex:1,paddingVertical:10,alignItems:"center",borderRadius:10},areaTabActive:{backgroundColor:"#153444"},areaText:{fontSize:11,color:colors.muted,fontWeight:"700"},areaTextActive:{color:colors.accent},
 sectionTitle:{fontSize:17,fontWeight:"800",color:colors.text,marginBottom:12},grid:{flexDirection:"row",flexWrap:"wrap",gap:10},metric:{width:"48%",flexGrow:1,minHeight:118,padding:14,borderRadius:16,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border},metricIcon:{width:36,height:36,borderRadius:11,backgroundColor:"#153444",alignItems:"center",justifyContent:"center"},metricValue:{color:colors.text,fontSize:21,fontWeight:"900",marginTop:10},metricLabel:{color:colors.muted,fontSize:11,marginTop:4},
 summaryCard:{padding:16,borderRadius:16,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border,marginTop:14,marginBottom:22},summaryTitle:{color:colors.text,fontSize:14,fontWeight:"800",marginBottom:10},financeLine:{flexDirection:"row",justifyContent:"space-between",paddingVertical:7},financeLabel:{color:colors.muted,fontSize:12},financeValue:{color:colors.text,fontSize:13,fontWeight:"800"},
 areaCard:{flexDirection:"row",alignItems:"center",gap:12,padding:15,borderRadius:16,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border,marginBottom:10},areaIcon:{width:42,height:42,borderRadius:13,backgroundColor:"#153444",alignItems:"center",justifyContent:"center"},areaCardTitle:{color:colors.text,fontSize:14,fontWeight:"800"},areaCardSub:{color:colors.muted,fontSize:11,lineHeight:16,marginTop:4},
 moduleHeading:{flexDirection:"row",justifyContent:"space-between",alignItems:"center",marginBottom:12},count:{color:colors.accent,fontSize:11,fontWeight:"800"},moduleGrid:{flexDirection:"row",flexWrap:"wrap",gap:9,marginBottom:14},moduleCard:{width:"48%",flexGrow:1,padding:13,borderRadius:15,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border,minHeight:96},moduleCardActive:{borderColor:colors.accent,backgroundColor:"#102c38"},moduleLabel:{color:colors.text,fontSize:12,fontWeight:"800",marginTop:8},moduleCount:{color:colors.muted,fontSize:10,marginTop:4},
 listCard:{padding:14,borderRadius:16,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border},listTitle:{color:colors.text,fontSize:15,fontWeight:"800",marginBottom:7},staffInput:{marginTop:12,marginBottom:9,paddingHorizontal:13,paddingVertical:12,borderRadius:11,borderWidth:1,borderColor:colors.border,backgroundColor:colors.background,color:colors.text,fontSize:13},staffAction:{alignItems:"center",paddingVertical:12,paddingHorizontal:14,borderRadius:11,backgroundColor:colors.accent,marginBottom:12},staffActionDisabled:{opacity:0.5},staffActionText:{color:"#07111f",fontSize:12,fontWeight:"900"},staffAccessRow:{flexDirection:"row",alignItems:"center",gap:10,paddingVertical:11,borderTopWidth:1,borderTopColor:colors.border},staffStatusButton:{paddingHorizontal:12,paddingVertical:8,borderRadius:9,borderWidth:1,borderColor:colors.border},staffStatusText:{color:colors.accent,fontSize:11,fontWeight:"800"},dataRow:{flexDirection:"row",alignItems:"center",paddingVertical:12,borderBottomWidth:1,borderBottomColor:colors.border,gap:8},dataCopy:{flex:1},dataTitle:{color:colors.text,fontSize:12,fontWeight:"700"},dataSubtitle:{color:colors.muted,fontSize:10,marginTop:4,lineHeight:15},trailing:{color:colors.accent,fontSize:10,fontWeight:"800",maxWidth:85,textAlign:"right"},empty:{alignItems:"center",padding:24,gap:8},emptyText:{color:colors.muted,fontSize:12,textAlign:"center"},
 notice:{padding:15,borderRadius:15,backgroundColor:"#24251f",borderWidth:1,borderColor:"#51482c",gap:10},noticeText:{color:"#e8d7a7",fontSize:12,lineHeight:18},retry:{alignSelf:"flex-start",paddingHorizontal:14,paddingVertical:9,borderRadius:9,backgroundColor:"#153444"},retryText:{color:colors.accent,fontWeight:"800",fontSize:12},softNotice:{flexDirection:"row",gap:8,padding:12,marginTop:12,borderRadius:12,backgroundColor:"#24251f"},softNoticeText:{color:"#e8d7a7",fontSize:11,lineHeight:17,flex:1},attendanceShortcut:{flexDirection:"row",alignItems:"center",gap:12,padding:13,borderRadius:15,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.accent,marginBottom:14},readOnlyNote:{color:colors.muted,fontSize:10,lineHeight:16,marginTop:13},
 timetableForm:{padding:14,marginTop:12,marginBottom:16,borderRadius:14,borderWidth:1,borderColor:colors.border,backgroundColor:colors.background},
 formHeading:{color:colors.text,fontSize:14,fontWeight:"800",marginBottom:10},formLabel:{color:colors.muted,fontSize:11,fontWeight:"700",marginTop:7},
 timeRow:{flexDirection:"row",gap:10},timeField:{flex:1},choiceWrap:{flexDirection:"row",flexWrap:"wrap",gap:8,marginTop:8,marginBottom:8},
 choiceChip:{paddingHorizontal:10,paddingVertical:8,borderRadius:10,borderWidth:1,borderColor:colors.border,backgroundColor:colors.surface},choiceChipActive:{borderColor:colors.accent,backgroundColor:"#153444"},choiceText:{color:colors.muted,fontSize:10,fontWeight:"700"},choiceTextActive:{color:colors.accent},
 dayWrap:{flexDirection:"row",flexWrap:"wrap",gap:7,marginTop:6,marginBottom:8},dayChip:{paddingHorizontal:10,paddingVertical:8,borderRadius:9,borderWidth:1,borderColor:colors.border},
 timetableEntry:{flexDirection:"row",alignItems:"center",gap:10,paddingVertical:11,borderBottomWidth:1,borderBottomColor:colors.border},deleteTimetable:{paddingHorizontal:11,paddingVertical:8,borderRadius:9,borderWidth:1,borderColor:colors.border}
});
