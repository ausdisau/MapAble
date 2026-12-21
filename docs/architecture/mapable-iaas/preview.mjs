// Offline reference only. Session is a test double, never accept client-supplied claims.
export function preview(catalog,session,request) {
  const denied = {mode:"unavailable", evidence_state:"unknown", source:null,
    limitations:["Preview unavailable. No live lookup occurred."],next_step:"Check preview access."};
  if (catalog?.status!=="proposal" || catalog.defaultEnabled!==false ||
      catalog.execution!=="read-only" || !Array.isArray(catalog.capabilities) ||
      session?.enabled!==true || session.invited!==true || session.consent!==true ||
      session.tenant!=="demo" || session.revoked!==false || !Array.isArray(session.scopes) ||
      !Number.isSafeInteger(session.expiresAt) || session.expiresAt<=Date.now() ||
      !request || Object.keys(request).length!==1 || !Object.hasOwn(request,"id")) return denied;
  const allowed = new Map([["access_find","access:read"],["transport_advisory","transport:read"]]);
  const scope=allowed.get(request.id);
  const rows=catalog.capabilities.filter(c=>c.id===request.id);
  if (!scope || rows.length!==1 || rows[0].scope!==scope || !session.scopes.includes(scope)) return denied;
  const access=request.id==="access_find";
  return {mode:"synthetic", evidence_state:"synthetic", source:"MapAble demo fixture",
    capability:request.id, summary:access?"Example venue has step-free entry. Bathroom access is unknown.":"Example route has a lift. Operating status is unknown.",
    limitations:["Fictional example only. No live availability or booking."],
    next_step:access?"Confirm bathroom clearance with the venue.":"Check lift status with the operator before travelling."};
}
