import { useEffect, useState } from "react";
import { SafeAreaView, ScrollView, View, Text, Pressable } from "react-native";
import { router } from "expo-router";
import { getInstitutionTransport, listInstitutionMemberships, type InstitutionTransportAssignmentMobile, type InstitutionMembership } from "../src/api";
import { colors } from "../src/theme";

export default function TransportScreen(){
  const [membership,setMembership]=useState<InstitutionMembership|null>(null);
  const [assignments,setAssignments]=useState<InstitutionTransportAssignmentMobile[]>([]);
  const [loading,setLoading]=useState(true),[error,setError]=useState("");
  async function load(){
    setLoading(true);setError("");
    try{
      const result=await listInstitutionMemberships();
      const active=(result.memberships||[]).find(item=>item.status==="active"&&item.role==="student");
      if(!active){setMembership(null);setAssignments([]);setError("No active student institution membership was found.");return;}
      setMembership(active);
      const data=await getInstitutionTransport(active.institutionId);
      setAssignments((data.assignments||[]).filter(item=>item.status==="active"));
    }catch(err:any){setError(err?.message||"Transport details could not be loaded.");}
    finally{setLoading(false);}
  }
  useEffect(()=>{void load();},[]);
  return <SafeAreaView style={{flex:1,backgroundColor:colors.background}}>
    <ScrollView contentContainerStyle={{padding:18,gap:14}}>
      <Pressable onPress={()=>router.back()}><Text style={{color:colors.accent,fontWeight:"700"}}>← Back</Text></Pressable>
      <View style={{gap:5}}><Text style={{color:colors.text,fontSize:25,fontWeight:"800"}}>My transport</Text><Text style={{color:colors.muted}}>{membership?.institutionName||"Institution transport details"}</Text></View>
      {loading?<Text style={{color:colors.muted}}>Loading transport details…</Text>:error?<View style={{padding:14,borderRadius:14,backgroundColor:colors.surface}}><Text style={{color:colors.text}}>{error}</Text><Pressable onPress={load} style={{marginTop:12}}><Text style={{color:colors.accent,fontWeight:"700"}}>Try again</Text></Pressable></View>:assignments.length===0?<View style={{padding:16,borderRadius:16,backgroundColor:colors.surface,gap:6}}><Text style={{color:colors.text,fontWeight:"700"}}>No active transport allocation</Text><Text style={{color:colors.muted}}>Your institution has not assigned a route and pickup stop for the current academic year.</Text></View>:assignments.map(item=><View key={item.id} style={{padding:16,borderRadius:16,backgroundColor:colors.surface,gap:8}}>
        <Text style={{color:colors.text,fontSize:18,fontWeight:"800"}}>{item.routeName}</Text>
        <Text style={{color:colors.muted}}>{item.routeCode} · {item.academicYear}</Text>
        <View style={{height:1,backgroundColor:colors.border}}/>
        <Text style={{color:colors.text,fontWeight:"700"}}>{item.registrationNumber} · {item.vehicleType}</Text>
        <Text style={{color:colors.muted}}>Driver: {item.driverName}{item.driverPhone?" · "+item.driverPhone:""}</Text>
        {item.attendantName?<Text style={{color:colors.muted}}>Attendant: {item.attendantName}{item.attendantPhone?" · "+item.attendantPhone:""}</Text>:null}
        <Text style={{color:colors.text,fontWeight:"700"}}>Pickup stop: {item.stopName}</Text>
        <Text style={{color:colors.muted}}>Pickup {item.pickupTime||"Not set"} · Drop {item.dropTime||"Not set"}</Text>
        <Text style={{color:colors.text,fontWeight:"700"}}>Transport fee: ₹{(item.feePaise/100).toFixed(2)}</Text>
        <Text style={{color:colors.muted}}>Effective from {item.effectiveFrom}</Text>
      </View>)}
    </ScrollView>
  </SafeAreaView>;
}
