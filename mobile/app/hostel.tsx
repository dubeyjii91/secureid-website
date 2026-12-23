import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { colors } from "../src/theme";
import { allocateHostelBed, createHostelBuilding, createHostelRoom, getHostelInventory, getHostelReviewQueue, getMyHostelApplications, listInstitutionMemberships, reviewHostelApplication, submitHostelApplication, type HostelApplicationMobile, type HostelRoomMobile, type InstitutionMembership } from "../src/api";

const year=new Date().getFullYear();
export default function HostelScreen(){
 const [memberships,setMemberships]=useState<InstitutionMembership[]>([]);
 const [institutionId,setInstitutionId]=useState("");
 const [role,setRole]=useState("");
 const [mine,setMine]=useState<HostelApplicationMobile[]>([]);
 const [queue,setQueue]=useState<HostelApplicationMobile[]>([]);
 const [rooms,setRooms]=useState<HostelRoomMobile[]>([]);
 const [buildings,setBuildings]=useState<Array<{id:string;name:string}>>([]);
 const [loading,setLoading]=useState(true);const [refreshing,setRefreshing]=useState(false);const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");const [message,setMessage]=useState("");
 const [academicYear,setAcademicYear]=useState(year+"-"+(year+1));const [stayType,setStayType]=useState<"new_admission"|"renewal">("new_admission");const [roomPreference,setRoomPreference]=useState<"no_preference"|"single"|"shared">("no_preference");const [studentNote,setStudentNote]=useState("");const [consent,setConsent]=useState(false);
 const [reviewNotes,setReviewNotes]=useState<Record<string,string>>({});const [roomDrafts,setRoomDrafts]=useState<Record<string,string>>({});
 const [buildingName,setBuildingName]=useState("");const [roomDraft,setRoomDraft]=useState({buildingId:"",roomNumber:"",roomType:"shared" as "single"|"shared"|"dormitory",capacity:"2",manualOccupiedBeds:"0"});
 const load=useCallback(async(quiet=false,selected=institutionId)=>{
  if(quiet)setRefreshing(true);else setLoading(true);setError("");
  try{
   const result=await listInstitutionMemberships();const active=(result.memberships||[]).filter(x=>x.status==="active");setMemberships(active);
   const chosen=active.find(x=>x.institutionId===selected)||active[0];
   if(!chosen){setInstitutionId("");setMine([]);setQueue([]);setRooms([]);setBuildings([]);return;}
   setInstitutionId(chosen.institutionId);setRole(chosen.role);
   const mineData=await getMyHostelApplications();setMine((mineData.applications||[]).filter(x=>x.institutionId===chosen.institutionId));
   const inventory=await getHostelInventory(chosen.institutionId);setRooms(inventory.rooms||[]);setBuildings(inventory.buildings||[]);
   if(["reviewer","institution_admin","warden","read_only"].includes(chosen.role)){try{const reviews=await getHostelReviewQueue(chosen.institutionId);setQueue(reviews.applications||[]);}catch{setQueue([]);}}
   else setQueue([]);
  }catch(e:any){setError(e?.message||"Hostel workspace could not be loaded.");}
  finally{setLoading(false);setRefreshing(false);}
 },[institutionId]);
 useEffect(()=>{void load(false,"");},[]);
 const isStudent=role==="student";const canReview=["reviewer","institution_admin","warden"].includes(role);const canManage=["institution_admin","warden"].includes(role);
 async function act(fn:()=>Promise<any>,success:string){setBusy(true);setError("");setMessage("");try{await fn();setMessage(success);await load(true,institutionId);}catch(e:any){setError(e?.message||"Hostel action failed.");}finally{setBusy(false);}}
 async function apply(){if(!consent){setError("Confirm consent before submitting the hostel application.");return;}await act(()=>submitHostelApplication({institutionId,academicYear,stayType,roomPreference,studentNote,consent:true}),"Hostel application submitted.");setConsent(false);setStudentNote("");}
 async function createBuilding(){if(buildingName.trim().length<2){setError("Enter a building name with at least two characters.");return;}await act(()=>createHostelBuilding(institutionId,buildingName.trim()),"Hostel building added.");setBuildingName("");}
 async function createRoom(){if(!roomDraft.buildingId||!roomDraft.roomNumber.trim()){setError("Choose a building and enter a room number.");return;}await act(()=>createHostelRoom(institutionId,{buildingId:roomDraft.buildingId,roomNumber:roomDraft.roomNumber.trim(),roomType:roomDraft.roomType,capacity:Number(roomDraft.capacity),manualOccupiedBeds:Number(roomDraft.manualOccupiedBeds)}),"Room added to hostel inventory.");setRoomDraft(x=>({...x,roomNumber:""}));}
 const list=canReview?queue:mine;
 return <SafeAreaView style={styles.safe}><ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={()=>load(true)} tintColor={colors.accent}/>}>
  <Pressable style={styles.back} onPress={()=>router.back()}><Ionicons name="arrow-back" size={20} color={colors.text}/><Text style={styles.backText}>Back</Text></Pressable><Text style={styles.eyebrow}>SECUREID · CAMPUS SERVICES</Text><Text style={styles.title}>Hostel management</Text><Text style={styles.subtitle}>Applications, room availability, review and bed allocation.</Text>
  {memberships.length>1?<View style={styles.card}><Text style={styles.heading}>Institution</Text><View style={styles.chips}>{memberships.map(item=><Pressable key={item.institutionId} onPress={()=>{setInstitutionId(item.institutionId);void load(false,item.institutionId);}} style={[styles.chip,institutionId===item.institutionId&&styles.chipOn]}><Text style={styles.chipText}>{item.institutionName}</Text></Pressable>)}</View></View>:null}
  {error?<Text accessibilityRole="alert" style={styles.error}>{error}</Text>:null}{message?<Text accessibilityRole="alert" style={styles.message}>{message}</Text>:null}
  {loading?<View style={styles.loading}><ActivityIndicator color={colors.accent}/><Text style={styles.muted}>Loading hostel records…</Text></View>:null}
  {!loading&&!memberships.length?<View style={styles.card}><Text style={styles.heading}>Institution connection required</Text><Text style={styles.muted}>Connect a student, reviewer, warden or administrator membership to use hostel services.</Text></View>:null}
  {!loading&&isStudent?<View style={styles.card}><Text style={styles.heading}>Apply for hostel accommodation</Text>
   <TextInput style={styles.input} value={academicYear} onChangeText={setAcademicYear} placeholder="Academic year (YYYY-YYYY)" placeholderTextColor={colors.muted}/>
   <Text style={styles.label}>Application type</Text><View style={styles.chips}>{(["new_admission","renewal"] as const).map(x=><Pressable key={x} onPress={()=>setStayType(x)} style={[styles.chip,stayType===x&&styles.chipOn]}><Text style={styles.chipText}>{x==="new_admission"?"New admission":"Renewal"}</Text></Pressable>)}</View>
   <Text style={styles.label}>Room preference</Text><View style={styles.chips}>{(["no_preference","single","shared"] as const).map(x=><Pressable key={x} onPress={()=>setRoomPreference(x)} style={[styles.chip,roomPreference===x&&styles.chipOn]}><Text style={styles.chipText}>{x.replaceAll("_"," ")}</Text></Pressable>)}</View>
   <TextInput style={[styles.input,styles.multiline]} value={studentNote} onChangeText={setStudentNote} placeholder="Additional note (optional)" placeholderTextColor={colors.muted} multiline maxLength={500}/>
   <Pressable onPress={()=>setConsent(x=>!x)} style={styles.consent}><Ionicons name={consent?"checkbox":"square-outline"} size={20} color={consent?colors.accent:colors.muted}/><Text style={styles.muted}>I consent to send this hostel application to my institution.</Text></Pressable>
   <Pressable disabled={busy} onPress={apply} style={styles.primary}><Text style={styles.primaryText}>{busy?"Submitting…":"Submit application"}</Text></Pressable>
  </View>:null}
  {!loading&&canManage?<View style={styles.card}><Text style={styles.heading}>Hostel inventory</Text><Text style={styles.label}>Buildings</Text>{buildings.map(x=><Text key={x.id} style={styles.muted}>• {x.name}</Text>)}<TextInput style={styles.input} value={buildingName} onChangeText={setBuildingName} placeholder="New building name" placeholderTextColor={colors.muted}/><Pressable disabled={busy} onPress={createBuilding} style={styles.secondary}><Text style={styles.secondaryText}>Add building</Text></Pressable>
   <Text style={styles.label}>Add room</Text><View style={styles.chips}>{buildings.map(x=><Pressable key={x.id} onPress={()=>setRoomDraft(v=>({...v,buildingId:x.id}))} style={[styles.chip,roomDraft.buildingId===x.id&&styles.chipOn]}><Text style={styles.chipText}>{x.name}</Text></Pressable>)}</View>
   <TextInput style={styles.input} value={roomDraft.roomNumber} onChangeText={roomNumber=>setRoomDraft(v=>({...v,roomNumber}))} placeholder="Room number" placeholderTextColor={colors.muted}/>
   <View style={styles.chips}>{(["single","shared","dormitory"] as const).map(x=><Pressable key={x} onPress={()=>setRoomDraft(v=>({...v,roomType:x}))} style={[styles.chip,roomDraft.roomType===x&&styles.chipOn]}><Text style={styles.chipText}>{x}</Text></Pressable>)}</View>
   <TextInput style={styles.input} value={roomDraft.capacity} onChangeText={capacity=>setRoomDraft(v=>({...v,capacity}))} keyboardType="number-pad" placeholder="Capacity 1–12" placeholderTextColor={colors.muted}/>
   <TextInput style={styles.input} value={roomDraft.manualOccupiedBeds} onChangeText={manualOccupiedBeds=>setRoomDraft(v=>({...v,manualOccupiedBeds}))} keyboardType="number-pad" placeholder="Already occupied beds" placeholderTextColor={colors.muted}/>
   <Pressable disabled={busy||!buildings.length} onPress={createRoom} style={styles.primary}><Text style={styles.primaryText}>Add room</Text></Pressable>
  </View>:null}
  {!loading?<View style={styles.card}><Text style={styles.heading}>Room availability</Text>{rooms.length?rooms.map(room=><Text key={room.id} style={styles.muted}>{room.buildingName} · {room.roomNumber} · {room.availableBeds} beds available / {room.capacity} · {room.status}</Text>):<Text style={styles.muted}>No hostel rooms have been configured.</Text>}</View>:null}
  <Text style={styles.heading}>{canReview?"Hostel application review queue":"My hostel applications"}</Text>
  {!loading&&!list.length?<View style={styles.card}><Text style={styles.muted}>No hostel applications to show.</Text></View>:null}
  {list.map(item=><View key={item.id} style={styles.application}><View style={styles.row}><Text style={styles.heading}>{item.institutionName}</Text><Text style={styles.status}>{item.status.replaceAll("_"," ")}</Text></View><Text style={styles.muted}>{item.academicYear} · {item.stayType.replaceAll("_"," ")} · {item.roomPreference.replaceAll("_"," ")}</Text>{item.studentNote?<Text style={styles.muted}>{item.studentNote}</Text>:null}{item.reviewNote?<Text style={styles.review}>Review note: {item.reviewNote}</Text>:null}{item.allocationId?<Text style={styles.review}>Allocated: {item.buildingName} · Room {item.roomNumber} · Bed {item.bedLabel}</Text>:null}
   {canReview&&["submitted","needs_correction"].includes(item.status)?<><TextInput style={styles.input} value={reviewNotes[item.id]||""} onChangeText={value=>setReviewNotes(x=>({...x,[item.id]:value}))} placeholder="Review note" placeholderTextColor={colors.muted} maxLength={500}/>{(["needs_correction","rejected","approved"] as const).map(status=><Pressable key={status} disabled={busy} onPress={()=>act(()=>reviewHostelApplication(item.id,status,reviewNotes[item.id]||""),"Hostel application reviewed.")} style={styles.secondary}><Text style={styles.secondaryText}>{status.replaceAll("_"," ")}</Text></Pressable>)}</>:null}
   {canReview&&item.status==="approved"&&!item.allocationId?<><View style={styles.chips}>{rooms.filter(room=>room.institutionId===item.institutionId&&room.status==="active"&&room.availableBeds>0).map(room=><Pressable key={room.id} onPress={()=>setRoomDrafts(x=>({...x,[item.id]:room.id}))} style={[styles.chip,roomDrafts[item.id]===room.id&&styles.chipOn]}><Text style={styles.chipText}>{room.buildingName} · {room.roomNumber} ({room.availableBeds})</Text></Pressable>)}</View><Pressable disabled={busy||!roomDrafts[item.id]} onPress={()=>act(()=>allocateHostelBed(item.id,roomDrafts[item.id]),"Bed allocated.")} style={styles.primary}><Text style={styles.primaryText}>Allocate bed</Text></Pressable></>:null}
  </View>)}
  <Text style={styles.footnote}>Room allocation and application decisions are checked by the institution API. Fee collection is not enabled in this app.</Text>
 </ScrollView></SafeAreaView>;
}
const styles=StyleSheet.create({safe:{flex:1,backgroundColor:colors.background},content:{padding:18,paddingBottom:42},back:{flexDirection:"row",alignItems:"center",gap:8,paddingVertical:8,marginBottom:18},backText:{color:colors.text,fontSize:13,fontWeight:"700"},eyebrow:{color:colors.accent,fontSize:10,fontWeight:"800",letterSpacing:1.4},title:{color:colors.text,fontSize:28,fontWeight:"900",marginTop:7},subtitle:{color:colors.muted,fontSize:13,lineHeight:19,marginTop:7,marginBottom:16},card:{padding:15,borderRadius:17,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border,marginBottom:12},heading:{color:colors.text,fontSize:15,fontWeight:"800",marginBottom:7},label:{color:colors.text,fontSize:12,fontWeight:"700",marginTop:12},muted:{color:colors.muted,fontSize:12,lineHeight:18,marginTop:4},chips:{flexDirection:"row",flexWrap:"wrap",gap:7,marginTop:7},chip:{paddingHorizontal:9,paddingVertical:8,borderRadius:10,borderWidth:1,borderColor:colors.border},chipOn:{borderColor:colors.accent,backgroundColor:"#123746"},chipText:{color:colors.text,fontSize:11},input:{marginTop:10,paddingHorizontal:12,paddingVertical:11,borderRadius:11,borderWidth:1,borderColor:colors.border,backgroundColor:colors.background,color:colors.text,fontSize:13},multiline:{minHeight:68,textAlignVertical:"top"},consent:{flexDirection:"row",alignItems:"center",gap:8,marginTop:12},primary:{alignItems:"center",padding:12,borderRadius:11,backgroundColor:colors.accent,marginTop:9},primaryText:{color:colors.background,fontSize:12,fontWeight:"800"},secondary:{alignItems:"center",padding:10,borderRadius:11,borderWidth:1,borderColor:colors.border,marginTop:7},secondaryText:{color:colors.text,fontSize:12,fontWeight:"700"},application:{padding:14,borderRadius:15,borderWidth:1,borderColor:colors.border,backgroundColor:colors.surface,marginTop:9,gap:6},row:{flexDirection:"row",justifyContent:"space-between",gap:6},status:{color:colors.accent,fontSize:10,fontWeight:"800",textTransform:"uppercase"},review:{color:"#8ce4bb",fontSize:12,marginTop:4},error:{color:"#ff9c91",padding:11,backgroundColor:"#34201f",borderRadius:10,marginVertical:8},message:{color:"#8ce4bb",padding:11,backgroundColor:"#14332b",borderRadius:10,marginVertical:8},loading:{padding:18,alignItems:"center",gap:8},footnote:{color:colors.muted,fontSize:11,lineHeight:17,marginTop:14,textAlign:"center"}});
