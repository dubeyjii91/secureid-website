export function createStudentLifecycleRepository(database) {
  if (!database || typeof database.prepare !== "function" || typeof database.exec !== "function") {
    throw new TypeError("A SQLite-compatible database is required.");
  }

  function transaction(work) {
    database.exec("BEGIN IMMEDIATE");
    try {
      const result = work();
      database.exec("COMMIT");
      return result;
    } catch (error) {
      try { database.exec("ROLLBACK"); } catch {}
      throw error;
    }
  }

  return {
    async findActiveStudent(institutionId, userId) {
      return database.prepare("SELECT id,status FROM institution_memberships WHERE institution_id=? AND user_id=? AND role='student' AND status IN ('active','suspended')").get(institutionId,userId) || null;
    },
    async listGuardians(institutionId, studentUserId) {
      return database.prepare("SELECT id,full_name AS fullName,relationship,email,phone,is_primary AS isPrimary,created_at AS createdAt,updated_at AS updatedAt FROM institution_student_guardians WHERE institution_id=? AND student_user_id=? ORDER BY is_primary DESC,full_name COLLATE NOCASE").all(institutionId,studentUserId);
    },
    async createGuardian({guardianId,auditId,institutionId,studentUserId,actorUserId,value,timestamp}) {
      return transaction(() => {
        database.prepare("INSERT INTO institution_student_guardians(id,institution_id,student_user_id,full_name,relationship,email,phone,is_primary,created_by,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)")
          .run(guardianId,institutionId,studentUserId,value.fullName,value.relationship,value.email,value.phone,value.isPrimary,actorUserId,timestamp,timestamp);
        database.prepare("INSERT INTO institution_student_lifecycle_audit(id,institution_id,student_user_id,actor_user_id,action,entity_id,details_json,created_at) VALUES(?,?,?,?,?,?,?,?)")
          .run(auditId,institutionId,studentUserId,actorUserId,"guardian_created",guardianId,JSON.stringify({relationship:value.relationship,isPrimary:!!value.isPrimary}),timestamp);
        return {changes:1};
      });
    },
    async updateGuardian({guardianId,institutionId,studentUserId,actorUserId,value,timestamp,auditId}) {
      return transaction(() => {
        const changed=database.prepare("UPDATE institution_student_guardians SET full_name=?,relationship=?,email=?,phone=?,is_primary=?,updated_at=? WHERE id=? AND institution_id=? AND student_user_id=?")
          .run(value.fullName,value.relationship,value.email,value.phone,value.isPrimary,timestamp,guardianId,institutionId,studentUserId);
        if (!changed.changes) return changed;
        database.prepare("INSERT INTO institution_student_lifecycle_audit(id,institution_id,student_user_id,actor_user_id,action,entity_id,details_json,created_at) VALUES(?,?,?,?,?,?,?,?)")
          .run(auditId,institutionId,studentUserId,actorUserId,"guardian_updated",guardianId,JSON.stringify({relationship:value.relationship,isPrimary:!!value.isPrimary}),timestamp);
        return changed;
      });
    },
    async deleteGuardian({guardianId,institutionId,studentUserId,actorUserId,timestamp,auditId}) {
      return transaction(() => {
        const changed=database.prepare("DELETE FROM institution_student_guardians WHERE id=? AND institution_id=? AND student_user_id=?").run(guardianId,institutionId,studentUserId);
        if (!changed.changes) return changed;
        database.prepare("INSERT INTO institution_student_lifecycle_audit(id,institution_id,student_user_id,actor_user_id,action,entity_id,details_json,created_at) VALUES(?,?,?,?,?,?,?,?)")
          .run(auditId,institutionId,studentUserId,actorUserId,"guardian_deleted",guardianId,"{}",timestamp);
        return changed;
      });
    },
    async listStatusHistory(institutionId,studentUserId) {
      return database.prepare("SELECT h.id,h.from_status AS fromStatus,h.to_status AS toStatus,h.reason,h.changed_at AS changedAt,u.email AS changedBy FROM institution_student_status_history h JOIN users u ON u.id=h.actor_user_id WHERE h.institution_id=? AND h.student_user_id=? ORDER BY h.changed_at DESC LIMIT 100").all(institutionId,studentUserId);
    }
  };
}


export function createPostgresStudentLifecycleRepository(pool) {
  if (!pool || typeof pool.query !== "function" || typeof pool.connect !== "function") {
    throw new TypeError("A PostgreSQL pool with query() and connect() is required.");
  }

  async function transaction(work) {
    const client=await pool.connect();
    try {
      await client.query("BEGIN");
      const result=await work(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      try { await client.query("ROLLBACK"); } catch {}
      throw error;
    } finally {
      client.release();
    }
  }

  return {
    async findActiveStudent(institutionId,userId) {
      const result=await pool.query("SELECT id,status FROM institution_memberships WHERE institution_id=$1 AND user_id=$2 AND role='student' AND status IN ('active','suspended') LIMIT 1",[institutionId,userId]);
      return result.rows[0] || null;
    },
    async listGuardians(institutionId,studentUserId) {
      const result=await pool.query('SELECT id,full_name AS "fullName",relationship,email,phone,is_primary AS "isPrimary",created_at AS "createdAt",updated_at AS "updatedAt" FROM institution_student_guardians WHERE institution_id=$1 AND student_user_id=$2 ORDER BY is_primary DESC,lower(full_name)',[institutionId,studentUserId]);
      return result.rows;
    },
    async createGuardian({guardianId,auditId,institutionId,studentUserId,actorUserId,value,timestamp}) {
      return transaction(async client=>{
        await client.query("INSERT INTO institution_student_guardians(id,institution_id,student_user_id,full_name,relationship,email,phone,is_primary,created_by,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10)",[guardianId,institutionId,studentUserId,value.fullName,value.relationship,value.email,value.phone,value.isPrimary,actorUserId,timestamp]);
        await client.query("INSERT INTO institution_student_lifecycle_audit(id,institution_id,student_user_id,actor_user_id,action,entity_id,details_json,created_at) VALUES($1,$2,$3,$4,'guardian_created',$5,$6,$7)",[auditId,institutionId,studentUserId,actorUserId,guardianId,JSON.stringify({relationship:value.relationship,isPrimary:!!value.isPrimary}),timestamp]);
        return {changes:1};
      });
    },
    async updateGuardian({guardianId,institutionId,studentUserId,actorUserId,value,timestamp,auditId}) {
      return transaction(async client=>{
        const changed=await client.query("UPDATE institution_student_guardians SET full_name=$1,relationship=$2,email=$3,phone=$4,is_primary=$5,updated_at=$6 WHERE id=$7 AND institution_id=$8 AND student_user_id=$9",[value.fullName,value.relationship,value.email,value.phone,value.isPrimary,timestamp,guardianId,institutionId,studentUserId]);
        if (!changed.rowCount) return {changes:0};
        await client.query("INSERT INTO institution_student_lifecycle_audit(id,institution_id,student_user_id,actor_user_id,action,entity_id,details_json,created_at) VALUES($1,$2,$3,$4,'guardian_updated',$5,$6,$7)",[auditId,institutionId,studentUserId,actorUserId,guardianId,JSON.stringify({relationship:value.relationship,isPrimary:!!value.isPrimary}),timestamp]);
        return {changes:changed.rowCount};
      });
    },
    async deleteGuardian({guardianId,institutionId,studentUserId,actorUserId,timestamp,auditId}) {
      return transaction(async client=>{
        const changed=await client.query("DELETE FROM institution_student_guardians WHERE id=$1 AND institution_id=$2 AND student_user_id=$3",[guardianId,institutionId,studentUserId]);
        if (!changed.rowCount) return {changes:0};
        await client.query("INSERT INTO institution_student_lifecycle_audit(id,institution_id,student_user_id,actor_user_id,action,entity_id,details_json,created_at) VALUES($1,$2,$3,$4,'guardian_deleted',$5,'{}',$6)",[auditId,institutionId,studentUserId,actorUserId,guardianId,timestamp]);
        return {changes:changed.rowCount};
      });
    },
    async listStatusHistory(institutionId,studentUserId) {
      const result=await pool.query('SELECT h.id,h.from_status AS "fromStatus",h.to_status AS "toStatus",h.reason,h.changed_at AS "changedAt",u.email AS "changedBy" FROM institution_student_status_history h JOIN users u ON u.id=h.actor_user_id WHERE h.institution_id=$1 AND h.student_user_id=$2 ORDER BY h.changed_at DESC LIMIT 100',[institutionId,studentUserId]);
      return result.rows;
    }
  };
}
