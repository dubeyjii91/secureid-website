import crypto from "node:crypto";
const id=()=>crypto.randomUUID();
const now=()=>new Date().toISOString();
const clean=(value,max=160)=>String(value??"").trim().slice(0,max);
const fail=(res,status,message)=>res.status(status).json({success:false,message});
const validDate=value=>/^20\d{2}-\d{2}-\d{2}$/.test(value)&&!Number.isNaN(Date.parse(value+"T00:00:00.000Z"))&&new Date(value+"T00:00:00.000Z").toISOString().slice(0,10)===value;

export function ensureInstitutionTransportSchema(database){
  database.exec(`
    CREATE TABLE IF NOT EXISTS institution_transport_vehicles(
      id TEXT PRIMARY KEY,institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
      registration_number TEXT NOT NULL,vehicle_type TEXT NOT NULL,capacity INTEGER NOT NULL CHECK(capacity BETWEEN 1 AND 100),
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','maintenance','inactive')),
      insurance_expiry TEXT,permit_expiry TEXT,notes TEXT,created_by TEXT NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL,updated_at TEXT NOT NULL,UNIQUE(institution_id,registration_number)
    );
    CREATE TABLE IF NOT EXISTS institution_transport_routes(
      id TEXT PRIMARY KEY,institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
      route_code TEXT NOT NULL,route_name TEXT NOT NULL,vehicle_id TEXT NOT NULL REFERENCES institution_transport_vehicles(id),
      driver_name TEXT NOT NULL,driver_phone TEXT,attendant_name TEXT,attendant_phone TEXT,
      start_time TEXT,end_time TEXT,status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','inactive')),
      created_by TEXT NOT NULL REFERENCES users(id),created_at TEXT NOT NULL,updated_at TEXT NOT NULL,
      UNIQUE(institution_id,route_code)
    );
    CREATE TABLE IF NOT EXISTS institution_transport_stops(
      id TEXT PRIMARY KEY,institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
      route_id TEXT NOT NULL REFERENCES institution_transport_routes(id) ON DELETE CASCADE,
      stop_name TEXT NOT NULL,sequence INTEGER NOT NULL CHECK(sequence BETWEEN 1 AND 100),
      pickup_time TEXT,drop_time TEXT,fee_paise INTEGER NOT NULL DEFAULT 0 CHECK(fee_paise>=0),
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','inactive')),
      created_at TEXT NOT NULL,updated_at TEXT NOT NULL,UNIQUE(route_id,sequence)
    );
    CREATE TABLE IF NOT EXISTS institution_transport_assignments(
      id TEXT PRIMARY KEY,institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
      student_user_id TEXT NOT NULL REFERENCES users(id),route_id TEXT NOT NULL REFERENCES institution_transport_routes(id),
      stop_id TEXT NOT NULL REFERENCES institution_transport_stops(id),academic_year TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','inactive')),
      effective_from TEXT NOT NULL,created_by TEXT NOT NULL REFERENCES users(id),created_at TEXT NOT NULL,updated_at TEXT NOT NULL,
      UNIQUE(institution_id,student_user_id,academic_year)
    );
    CREATE TABLE IF NOT EXISTS institution_transport_audit(
      id TEXT PRIMARY KEY,institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
      actor_user_id TEXT NOT NULL REFERENCES users(id),action TEXT NOT NULL,entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,details_json TEXT NOT NULL,created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_transport_assignments_student ON institution_transport_assignments(institution_id,student_user_id,status);
    CREATE INDEX IF NOT EXISTS idx_transport_routes_vehicle ON institution_transport_routes(institution_id,vehicle_id,status);
    CREATE INDEX IF NOT EXISTS idx_transport_stops_route ON institution_transport_stops(institution_id,route_id,sequence);
  `);
}

export function registerInstitutionTransport({app,database,requireAuth,requireMfaProduction,enforceSameOrigin,getInstitutionMembership,hasInstitutionFeature}){
  ensureInstitutionTransportSchema(database);
  function member(req,res,institutionId,roles){
    const value=getInstitutionMembership(req.user.id,institutionId);
    if(!value||value.status!=="active"||!roles.includes(value.role)){fail(res,403,"Your institution role does not allow this transport action.");return null;}
    if(!hasInstitutionFeature(institutionId,"student_management")){fail(res,403,"Student management must be enabled for institution transport.");return null;}
    return value;
  }
  function audit(institutionId,actor,action,entityType,entityId,details={}){
    database.prepare("INSERT INTO institution_transport_audit(id,institution_id,actor_user_id,action,entity_type,entity_id,details_json,created_at) VALUES(?,?,?,?,?,?,?,?)")
      .run(id(),institutionId,actor,action,entityType,entityId,JSON.stringify(details),now());
  }
  function activeAssignmentCount(routeId){
    return Number(database.prepare("SELECT COUNT(*) AS n FROM institution_transport_assignments WHERE route_id=? AND status='active'").get(routeId).n);
  }
  function ensureCapacity(route,excludeAssignmentId=null){
    const activeRoute=database.prepare("SELECT status FROM institution_transport_routes WHERE id=? AND institution_id=?").get(route.id,route.institutionId);
    if(!activeRoute||activeRoute.status!=="active")return "The selected route is not active.";
    const vehicle=database.prepare("SELECT capacity,status FROM institution_transport_vehicles WHERE id=? AND institution_id=?").get(route.vehicleId,route.institutionId);
    if(!vehicle||vehicle.status!=="active")return "The selected vehicle is not active.";
    const count=Number(database.prepare(`SELECT COUNT(*) AS n FROM institution_transport_assignments a JOIN institution_transport_routes r ON r.id=a.route_id
      WHERE a.institution_id=? AND r.vehicle_id=? AND a.status='active' AND (? IS NULL OR a.id<>?)`).get(route.institutionId,route.vehicleId,excludeAssignmentId,excludeAssignmentId).n);
    return count>=Number(vehicle.capacity)?"The vehicle has reached its assigned student capacity.":null;
  }

  app.get("/api/institutions/:institutionId/transport",requireAuth,requireMfaProduction,(req,res,next)=>{
    try{
      const institutionId=clean(req.params.institutionId,128),memberValue=member(req,res,institutionId,["institution_admin","warden","reviewer","read_only","student"]);
      if(!memberValue)return;
      const studentOnly=memberValue.role==="student";
      const vehicles=database.prepare("SELECT id,registration_number AS registrationNumber,vehicle_type AS vehicleType,capacity,status,insurance_expiry AS insuranceExpiry,permit_expiry AS permitExpiry,notes FROM institution_transport_vehicles WHERE institution_id=? ORDER BY registration_number").all(institutionId);
      const routes=database.prepare(`SELECT r.id,r.route_code AS routeCode,r.route_name AS routeName,r.vehicle_id AS vehicleId,
        v.registration_number AS registrationNumber,v.vehicle_type AS vehicleType,v.capacity,v.status AS vehicleStatus,
        r.driver_name AS driverName,r.driver_phone AS driverPhone,r.attendant_name AS attendantName,r.attendant_phone AS attendantPhone,
        r.start_time AS startTime,r.end_time AS endTime,r.status,
        (SELECT COUNT(*) FROM institution_transport_assignments a WHERE a.route_id=r.id AND a.status='active') AS assignedCount,
        (SELECT COUNT(*) FROM institution_transport_assignments a JOIN institution_transport_routes r2 ON r2.id=a.route_id
          WHERE r2.vehicle_id=r.vehicle_id AND a.institution_id=r.institution_id AND a.status='active') AS vehicleAssignedCount
        FROM institution_transport_routes r JOIN institution_transport_vehicles v ON v.id=r.vehicle_id
        WHERE r.institution_id=? ${studentOnly?"AND EXISTS(SELECT 1 FROM institution_transport_assignments a WHERE a.route_id=r.id AND a.student_user_id=? AND a.status='active')":""}
        ORDER BY r.route_name`).all(...(studentOnly?[institutionId,req.user.id]:[institutionId]));
      const routeIds=routes.map(route=>route.id);
      const stops=routeIds.length?database.prepare(`SELECT id,route_id AS routeId,stop_name AS stopName,sequence,pickup_time AS pickupTime,drop_time AS dropTime,fee_paise AS feePaise,status
        FROM institution_transport_stops WHERE institution_id=? AND route_id IN (${routeIds.map(()=>"?").join(",")}) ORDER BY route_id,sequence`).all(institutionId,...routeIds):[];
      const assignments=database.prepare(`SELECT a.id,a.student_user_id AS studentUserId,u.email AS studentEmail,a.route_id AS routeId,
        r.route_name AS routeName,r.route_code AS routeCode,a.stop_id AS stopId,s.stop_name AS stopName,s.pickup_time AS pickupTime,
        s.drop_time AS dropTime,s.fee_paise AS feePaise,a.academic_year AS academicYear,a.status,a.effective_from AS effectiveFrom,
        v.registration_number AS registrationNumber,v.vehicle_type AS vehicleType,r.driver_name AS driverName,r.driver_phone AS driverPhone,
        r.attendant_name AS attendantName,r.attendant_phone AS attendantPhone
        FROM institution_transport_assignments a JOIN users u ON u.id=a.student_user_id
        JOIN institution_transport_routes r ON r.id=a.route_id JOIN institution_transport_stops s ON s.id=a.stop_id
        JOIN institution_transport_vehicles v ON v.id=r.vehicle_id
        WHERE a.institution_id=? ${studentOnly?"AND a.student_user_id=?":""} ORDER BY a.academic_year DESC,u.email`).all(...(studentOnly?[institutionId,req.user.id]:[institutionId]));
      res.setHeader("Cache-Control","private, no-store");
      res.json({success:true,vehicles:studentOnly?[]:vehicles,routes,stops,assignments,canManage:["institution_admin","warden"].includes(memberValue.role)});
    }catch(error){next(error);}
  });

  app.post("/api/institutions/:institutionId/transport/vehicles",enforceSameOrigin,requireAuth,requireMfaProduction,(req,res,next)=>{
    try{
      const institutionId=clean(req.params.institutionId,128);if(!member(req,res,institutionId,["institution_admin"]))return;
      const registrationNumber=clean(req.body?.registrationNumber,24).toUpperCase(),vehicleType=clean(req.body?.vehicleType,40),
        capacity=Number(req.body?.capacity),insuranceExpiry=clean(req.body?.insuranceExpiry,10),permitExpiry=clean(req.body?.permitExpiry,10),notes=clean(req.body?.notes,500);
      if(registrationNumber.length<4||!/^[A-Z0-9 -]+$/.test(registrationNumber)||!vehicleType||!Number.isInteger(capacity)||capacity<1||capacity>100||
        (insuranceExpiry&&!validDate(insuranceExpiry))||(permitExpiry&&!validDate(permitExpiry)))return fail(res,400,"Enter a valid vehicle number, type, capacity and expiry dates.");
      const timestamp=now(),vehicleId=id();
      database.exec("BEGIN IMMEDIATE");
      try{
        database.prepare(`INSERT INTO institution_transport_vehicles(id,institution_id,registration_number,vehicle_type,capacity,insurance_expiry,permit_expiry,notes,created_by,created_at,updated_at)
          VALUES(?,?,?,?,?,?,?,?,?,?,?)`).run(vehicleId,institutionId,registrationNumber,vehicleType,capacity,insuranceExpiry||null,permitExpiry||null,notes||null,req.user.id,timestamp,timestamp);
        audit(institutionId,req.user.id,"transport_vehicle_created","vehicle",vehicleId,{registrationNumber,capacity});
        database.exec("COMMIT");res.status(201).json({success:true,vehicleId});
      }catch(error){try{database.exec("ROLLBACK");}catch{}throw error;}
    }catch(error){if(String(error?.code||"").includes("CONSTRAINT"))return fail(res,409,"A vehicle with this registration number already exists.");next(error);}
  });

  app.patch("/api/institutions/:institutionId/transport/vehicles/:vehicleId",enforceSameOrigin,requireAuth,requireMfaProduction,(req,res,next)=>{
    try{
      const institutionId=clean(req.params.institutionId,128);if(!member(req,res,institutionId,["institution_admin"]))return;
      const vehicleId=clean(req.params.vehicleId,128),vehicle=database.prepare("SELECT * FROM institution_transport_vehicles WHERE id=? AND institution_id=?").get(vehicleId,institutionId);
      if(!vehicle)return fail(res,404,"Vehicle was not found.");
      const capacity=req.body?.capacity===undefined?Number(vehicle.capacity):Number(req.body.capacity),status=clean(req.body?.status||vehicle.status,20);
      if(!Number.isInteger(capacity)||capacity<1||capacity>100||!["active","maintenance","inactive"].includes(status))return fail(res,400,"Choose a valid vehicle capacity and status.");
      database.exec("BEGIN IMMEDIATE");
      try{
        const assigned=Number(database.prepare(`SELECT COUNT(*) AS n FROM institution_transport_assignments a JOIN institution_transport_routes r ON r.id=a.route_id
          WHERE r.vehicle_id=? AND a.institution_id=? AND a.status='active'`).get(vehicleId,institutionId).n);
        if(capacity<assigned){database.exec("ROLLBACK");return fail(res,409,"Vehicle capacity cannot be lower than its active student assignments.");}
        if(status!=="active"&&assigned>0){database.exec("ROLLBACK");return fail(res,409,"Move or deactivate active student assignments before pausing this vehicle.");}
        const timestamp=now();
        database.prepare("UPDATE institution_transport_vehicles SET capacity=?,status=?,updated_at=? WHERE id=? AND institution_id=?").run(capacity,status,timestamp,vehicleId,institutionId);
        audit(institutionId,req.user.id,"transport_vehicle_updated","vehicle",vehicleId,{capacity,status});
        database.exec("COMMIT");res.json({success:true});
      }catch(error){try{database.exec("ROLLBACK");}catch{}throw error;}
    }catch(error){next(error);}
  });

  app.post("/api/institutions/:institutionId/transport/routes",enforceSameOrigin,requireAuth,requireMfaProduction,(req,res,next)=>{
    try{
      const institutionId=clean(req.params.institutionId,128);if(!member(req,res,institutionId,["institution_admin"]))return;
      const routeCode=clean(req.body?.routeCode,24).toUpperCase(),routeName=clean(req.body?.routeName,100),vehicleId=clean(req.body?.vehicleId,128),
        driverName=clean(req.body?.driverName,100),driverPhone=clean(req.body?.driverPhone,20),attendantName=clean(req.body?.attendantName,100),
        attendantPhone=clean(req.body?.attendantPhone,20),startTime=clean(req.body?.startTime,5),endTime=clean(req.body?.endTime,5);
      const vehicle=database.prepare("SELECT id,status FROM institution_transport_vehicles WHERE id=? AND institution_id=?").get(vehicleId,institutionId);
      if(routeCode.length<2||!routeName||!vehicle||vehicle.status!=="active"||!driverName||
        (driverPhone&&!/^\+?[0-9 ()-]{7,20}$/.test(driverPhone))||(attendantPhone&&!/^\+?[0-9 ()-]{7,20}$/.test(attendantPhone))||
        (startTime&&!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(startTime))||(endTime&&!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(endTime)))return fail(res,400,"Choose an active vehicle and enter valid route, driver and schedule details.");
      const routeId=id(),timestamp=now();
      database.exec("BEGIN IMMEDIATE");
      try{
        database.prepare(`INSERT INTO institution_transport_routes(id,institution_id,route_code,route_name,vehicle_id,driver_name,driver_phone,attendant_name,attendant_phone,start_time,end_time,created_by,created_at,updated_at)
          VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(routeId,institutionId,routeCode,routeName,vehicleId,driverName,driverPhone||null,attendantName||null,attendantPhone||null,startTime||null,endTime||null,req.user.id,timestamp,timestamp);
        audit(institutionId,req.user.id,"transport_route_created","route",routeId,{routeCode,routeName,vehicleId});
        database.exec("COMMIT");res.status(201).json({success:true,routeId});
      }catch(error){try{database.exec("ROLLBACK");}catch{}throw error;}
    }catch(error){if(String(error?.code||"").includes("CONSTRAINT"))return fail(res,409,"A route with this code already exists.");next(error);}
  });

  app.patch("/api/institutions/:institutionId/transport/routes/:routeId",enforceSameOrigin,requireAuth,requireMfaProduction,(req,res,next)=>{
    try{
      const institutionId=clean(req.params.institutionId,128);if(!member(req,res,institutionId,["institution_admin"]))return;
      const routeId=clean(req.params.routeId,128),route=database.prepare("SELECT * FROM institution_transport_routes WHERE id=? AND institution_id=?").get(routeId,institutionId);
      if(!route)return fail(res,404,"Route was not found.");
      const status=clean(req.body?.status||route.status,20);
      if(!["active","inactive"].includes(status))return fail(res,400,"Choose a valid route status.");
      database.exec("BEGIN IMMEDIATE");
      try{
        if(status==="inactive"&&activeAssignmentCount(routeId)>0){database.exec("ROLLBACK");return fail(res,409,"Deactivate student assignments before pausing this route.");}
        if(status==="active"&&database.prepare("SELECT status FROM institution_transport_vehicles WHERE id=? AND institution_id=?").get(route.vehicle_id,institutionId)?.status!=="active"){database.exec("ROLLBACK");return fail(res,409,"An active vehicle is required to activate this route.");}
        const timestamp=now();
        database.prepare("UPDATE institution_transport_routes SET status=?,updated_at=? WHERE id=? AND institution_id=?").run(status,timestamp,routeId,institutionId);
        audit(institutionId,req.user.id,"transport_route_updated","route",routeId,{status});
        database.exec("COMMIT");res.json({success:true});
      }catch(error){try{database.exec("ROLLBACK");}catch{}throw error;}
    }catch(error){next(error);}
  });

  app.post("/api/institutions/:institutionId/transport/routes/:routeId/stops",enforceSameOrigin,requireAuth,requireMfaProduction,(req,res,next)=>{
    try{
      const institutionId=clean(req.params.institutionId,128);if(!member(req,res,institutionId,["institution_admin"]))return;
      const routeId=clean(req.params.routeId,128),route=database.prepare("SELECT id FROM institution_transport_routes WHERE id=? AND institution_id=?").get(routeId,institutionId);
      if(!route)return fail(res,404,"Route was not found.");
      const stopName=clean(req.body?.stopName,100),sequence=Number(req.body?.sequence),pickupTime=clean(req.body?.pickupTime,5),
        dropTime=clean(req.body?.dropTime,5),feePaise=Number(req.body?.feePaise||0);
      if(!stopName||!Number.isInteger(sequence)||sequence<1||sequence>100||!Number.isInteger(feePaise)||feePaise<0||
        (pickupTime&&!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(pickupTime))||(dropTime&&!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(dropTime)))return fail(res,400,"Enter a valid stop, sequence, pickup/drop time and transport fee.");
      const stopId=id(),timestamp=now();
      database.exec("BEGIN IMMEDIATE");
      try{
        database.prepare(`INSERT INTO institution_transport_stops(id,institution_id,route_id,stop_name,sequence,pickup_time,drop_time,fee_paise,created_at,updated_at)
          VALUES(?,?,?,?,?,?,?,?,?,?)`).run(stopId,institutionId,routeId,stopName,sequence,pickupTime||null,dropTime||null,feePaise,timestamp,timestamp);
        audit(institutionId,req.user.id,"transport_stop_created","stop",stopId,{routeId,stopName,sequence});
        database.exec("COMMIT");res.status(201).json({success:true,stopId});
      }catch(error){try{database.exec("ROLLBACK");}catch{}throw error;}
    }catch(error){if(String(error?.code||"").includes("CONSTRAINT"))return fail(res,409,"This route already has a stop with that sequence.");next(error);}
  });

  app.patch("/api/institutions/:institutionId/transport/stops/:stopId",enforceSameOrigin,requireAuth,requireMfaProduction,(req,res,next)=>{
    try{
      const institutionId=clean(req.params.institutionId,128);if(!member(req,res,institutionId,["institution_admin"]))return;
      const stopId=clean(req.params.stopId,128),stop=database.prepare("SELECT * FROM institution_transport_stops WHERE id=? AND institution_id=?").get(stopId,institutionId);
      if(!stop)return fail(res,404,"Stop was not found.");
      const status=clean(req.body?.status||stop.status,20);
      if(!["active","inactive"].includes(status))return fail(res,400,"Choose a valid stop status.");
      database.exec("BEGIN IMMEDIATE");
      try{
        if(status==="inactive"&&Number(database.prepare("SELECT COUNT(*) AS n FROM institution_transport_assignments WHERE stop_id=? AND institution_id=? AND status='active'").get(stopId,institutionId).n)>0){database.exec("ROLLBACK");return fail(res,409,"Move or deactivate active student assignments before pausing this stop.");}
        const timestamp=now();
        database.prepare("UPDATE institution_transport_stops SET status=?,updated_at=? WHERE id=? AND institution_id=?").run(status,timestamp,stopId,institutionId);
        audit(institutionId,req.user.id,"transport_stop_updated","stop",stopId,{status});
        database.exec("COMMIT");res.json({success:true});
      }catch(error){try{database.exec("ROLLBACK");}catch{}throw error;}
    }catch(error){next(error);}
  });

  app.post("/api/institutions/:institutionId/transport/assignments",enforceSameOrigin,requireAuth,requireMfaProduction,(req,res,next)=>{
    try{
      const institutionId=clean(req.params.institutionId,128);if(!member(req,res,institutionId,["institution_admin"]))return;
      const studentUserId=clean(req.body?.studentUserId,128),routeId=clean(req.body?.routeId,128),stopId=clean(req.body?.stopId,128),
        academicYear=clean(req.body?.academicYear,12),effectiveFrom=clean(req.body?.effectiveFrom,10)||now().slice(0,10);
      const student=getInstitutionMembership(studentUserId,institutionId);
      const route=database.prepare("SELECT id,vehicle_id AS vehicleId,institution_id AS institutionId,status FROM institution_transport_routes WHERE id=? AND institution_id=?").get(routeId,institutionId);
      const stop=database.prepare("SELECT id,route_id AS routeId,status FROM institution_transport_stops WHERE id=? AND institution_id=?").get(stopId,institutionId);
      if(!studentUserId||!student||student.status!=="active"||student.role!=="student"||!route||route.status!=="active"||!stop||stop.routeId!==routeId||stop.status!=="active"||
        !/^20\d{2}(-\d{2})?$/.test(academicYear)||!validDate(effectiveFrom))return fail(res,400,"Choose an active student, route, stop and valid academic year/effective date.");
      database.exec("BEGIN IMMEDIATE");
      try{
        const activeStop=database.prepare("SELECT status,route_id AS routeId FROM institution_transport_stops WHERE id=? AND institution_id=?").get(stopId,institutionId);
        if(!activeStop||activeStop.status!=="active"||activeStop.routeId!==routeId){database.exec("ROLLBACK");return fail(res,409,"An active stop on the selected route is required.");}
        const capacityError=ensureCapacity(route);
        if(capacityError){database.exec("ROLLBACK");return fail(res,409,capacityError);}
        const existing=database.prepare("SELECT id,status FROM institution_transport_assignments WHERE institution_id=? AND student_user_id=? AND academic_year=?").get(institutionId,studentUserId,academicYear);
        const timestamp=now();
        let assignmentId;
        if(existing){
          if(existing.status==="active"){database.exec("ROLLBACK");return fail(res,409,"This student already has an active transport assignment for that academic year.");}
          assignmentId=existing.id;
          database.prepare("UPDATE institution_transport_assignments SET route_id=?,stop_id=?,status='active',effective_from=?,created_by=?,updated_at=? WHERE id=?")
            .run(routeId,stopId,effectiveFrom,req.user.id,timestamp,assignmentId);
        }else{
          assignmentId=id();
          database.prepare(`INSERT INTO institution_transport_assignments(id,institution_id,student_user_id,route_id,stop_id,academic_year,status,effective_from,created_by,created_at,updated_at)
            VALUES(?,?,?,?,?,?,'active',?,?,?,?)`).run(assignmentId,institutionId,studentUserId,routeId,stopId,academicYear,effectiveFrom,req.user.id,timestamp,timestamp);
        }
        audit(institutionId,req.user.id,"transport_student_assigned","assignment",assignmentId,{studentUserId,routeId,stopId,academicYear});
        database.exec("COMMIT");
        res.status(201).json({success:true,assignmentId});
      }catch(error){try{database.exec("ROLLBACK");}catch{}throw error;}
    }catch(error){if(String(error?.code||"").includes("CONSTRAINT"))return fail(res,409,"This student already has a transport assignment for that academic year.");next(error);}
  });

  app.patch("/api/institutions/:institutionId/transport/assignments/:assignmentId",enforceSameOrigin,requireAuth,requireMfaProduction,(req,res,next)=>{
    try{
      const institutionId=clean(req.params.institutionId,128);if(!member(req,res,institutionId,["institution_admin"]))return;
      const assignmentId=clean(req.params.assignmentId,128),assignment=database.prepare("SELECT * FROM institution_transport_assignments WHERE id=? AND institution_id=?").get(assignmentId,institutionId);
      if(!assignment)return fail(res,404,"Transport assignment was not found.");
      const status=clean(req.body?.status,20);
      if(!["active","inactive"].includes(status))return fail(res,400,"Choose active or inactive assignment status.");
      database.exec("BEGIN IMMEDIATE");
      try{
        if(status==="active"){
          const route=database.prepare("SELECT id,vehicle_id AS vehicleId,institution_id AS institutionId,status FROM institution_transport_routes WHERE id=? AND institution_id=?").get(assignment.route_id,institutionId);
          if(!route||route.status!=="active"){database.exec("ROLLBACK");return fail(res,409,"An active route is required to reactivate this assignment.");}
          const activeStop=database.prepare("SELECT status,route_id AS routeId FROM institution_transport_stops WHERE id=? AND institution_id=?").get(assignment.stop_id,institutionId);
          if(!activeStop||activeStop.status!=="active"||activeStop.routeId!==assignment.route_id){database.exec("ROLLBACK");return fail(res,409,"An active stop on the selected route is required.");}
          const capacityError=ensureCapacity(route,assignmentId);if(capacityError){database.exec("ROLLBACK");return fail(res,409,capacityError);}
        }
        const timestamp=now();
        database.prepare("UPDATE institution_transport_assignments SET status=?,updated_at=? WHERE id=? AND institution_id=?").run(status,timestamp,assignmentId,institutionId);
        audit(institutionId,req.user.id,"transport_assignment_status_changed","assignment",assignmentId,{status});
        database.exec("COMMIT");res.json({success:true});
      }catch(error){try{database.exec("ROLLBACK");}catch{}throw error;}
    }catch(error){next(error);}
  });
}
