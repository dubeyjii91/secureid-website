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
    async createGuardian({guardianId,institutionId,studentUserId,actorUserId,value,timestamp}) {
      return transaction(() => {
        database.prepare("INSERT INTO institution_student_guardians(id,institution_id,student_user_id,full_name,relationship,email,phone,is_primary,created_by,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)")
          .run(guardianId,institutionId,studentUserId,value.fullName,value.relationship,value.email,value.phone,value.isPrimary,actorUserId,timestamp,timestamp);
        database.prepare("INSERT INTO institution_student_lifecycle_audit(id,institution_id,student_user_id,actor_user_id,action,entity_id,details_json,created_at) VALUES(?,?,?,?,?,?,?,?)")
          .run(guardianId + ":audit",institutionId,studentUserId,actorUserId,"guardian_created",guardianId,JSON.stringify({relationship:value.relationship,isPrimary:!!value.isPrimary}),timestamp);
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
