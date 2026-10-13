import { NextRequest, NextResponse } from "next/server";
import { resolveTenantId } from "@/lib/admin-api";
import { requireModuleApi } from "@/lib/admin/modules";
import { withPg, platformAudit } from "@/lib/crm/enterprise";

// PATCH /api/admin/crm/grooming-records/[id] — update a grooming session.
// Body: { notes?, petBehaviorNotes?, coatCondition?, skinCondition?,
//         mattingLevel?, servicesSummary?, customerVisibleNotes?,
//         recommendNextVisit?, recommendedNextVisitDate? }
// Used by CustomerDetailsView handleAddGroomingNotePrompt to append
// clinical notes to a completed grooming session.
//
// [id] may be a crm_grooming_records id OR a completed crm_appointments id
// (the list endpoint sources its rows from completed appointments). An
// appointment id resolves to its clinical record row — found by
// appointment_id, or created on first write with the same find-or-create
// the employee photos flow uses (one clinical record per appointment).
export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const gate = await requireModuleApi("customers", "write"); if (gate) return gate;
  const { id } = await ctx.params;
  let body: any; try { body = await req.json(); } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }

  return withPg(async (client) => {
    const tenant = resolveTenantId(req);
    // Resolve the clinical record: by its own id, else by appointment id.
    let rec = await client.query(`SELECT id::text, notes FROM public.crm_grooming_records WHERE tenant_id = $1 AND id = $2::uuid LIMIT 1`, [tenant, id]);
    if (!rec.rows[0]) {
      rec = await client.query(`SELECT id::text, notes FROM public.crm_grooming_records WHERE tenant_id = $1 AND appointment_id = $2::uuid LIMIT 1`, [tenant, id]);
    }
    if (!rec.rows[0]) {
      const appt = await client.query(
        `SELECT a.customer_id::text AS customer_id, a.assigned_groomer_id::text AS groomer_id,
                a.starts_at, a.completed_at,
                (SELECT ap.pet_id::text FROM public.crm_appointment_pets ap
                  WHERE ap.appointment_id = a.id ORDER BY ap.sequence_no NULLS LAST LIMIT 1) AS pet_id
           FROM public.crm_appointments a
          WHERE a.tenant_id = $1 AND a.id = $2::uuid AND a.status = 'completed' LIMIT 1`,
        [tenant, id],
      );
      if (!appt.rows[0] || !appt.rows[0].pet_id) return NextResponse.json({ error: "Grooming record not found" }, { status: 404 });
      const a = appt.rows[0];
      rec = await client.query(
        `INSERT INTO public.crm_grooming_records
           (id, tenant_id, appointment_id, customer_id, pet_id, groomer_id, started_at, completed_at, created_at, updated_at)
         VALUES (gen_random_uuid(), $1, $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6, $7, now(), now())
         RETURNING id::text, notes`,
        [tenant, id, a.customer_id, a.pet_id, a.groomer_id, a.starts_at, a.completed_at || a.starts_at],
      );
    }
    const recordId = String(rec.rows[0].id);

    await client.query("BEGIN");
    try {
      // If appending a note (not replacing), combine with existing
      const existingNotes = rec.rows[0].notes || "";
      const newNotes = body.appendNote
        ? (existingNotes ? `${existingNotes} • ${body.appendNote}` : body.appendNote)
        : body.notes ?? existingNotes;

      const sets: string[] = []; const vals: any[] = []; let pi = 1;
      sets.push(`notes = $${pi++}`); vals.push(newNotes);
      if (body.petBehaviorNotes !== undefined) { sets.push(`pet_behavior_notes = $${pi++}`); vals.push(body.petBehaviorNotes); }
      if (body.coatCondition !== undefined) { sets.push(`coat_condition = $${pi++}`); vals.push(body.coatCondition); }
      if (body.skinCondition !== undefined) { sets.push(`skin_condition = $${pi++}`); vals.push(body.skinCondition); }
      if (body.mattingLevel !== undefined) { sets.push(`matting_level = $${pi++}`); vals.push(body.mattingLevel); }
      if (body.servicesSummary !== undefined) { sets.push(`services_summary = $${pi++}`); vals.push(body.servicesSummary); }
      if (body.customerVisibleNotes !== undefined) { sets.push(`customer_visible_notes = $${pi++}`); vals.push(body.customerVisibleNotes); }
      if (body.recommendNextVisit !== undefined) { sets.push(`recommend_next_visit = $${pi++}`); vals.push(body.recommendNextVisit); }
      if (body.recommendedNextVisitDate !== undefined) { sets.push(`recommended_next_visit_date = $${pi++}`); vals.push(body.recommendedNextVisitDate); }
      sets.push(`updated_at = now()`);
      vals.push(recordId);

      await client.query(`UPDATE public.crm_grooming_records SET ${sets.join(", ")} WHERE id = $${pi}::uuid`, vals);

      try {
        await client.query("SAVEPOINT audit_sp");
        await platformAudit(client, {
          action: "crm.grooming_record.updated",
          targetType: "crm_grooming_record",
          targetId: recordId,
          actorRole: "admin",
          metadata: { fields: Object.keys(body) },
        });
        await client.query("RELEASE SAVEPOINT audit_sp");
      } catch { await client.query("ROLLBACK TO SAVEPOINT audit_sp").catch(() => {}); }

      await client.query("COMMIT");
      return NextResponse.json({ ok: true, notes: newNotes });
    } catch (e: any) {
      await client.query("ROLLBACK").catch(() => {});
      return NextResponse.json({ error: e?.message }, { status: 500 });
    }
  }).then((r) => r ?? NextResponse.json({ error: "DB unavailable" }, { status: 503 }))
    .catch((e: any) => NextResponse.json({ error: e?.message }, { status: 500 }));
}
