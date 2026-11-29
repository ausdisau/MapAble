export default function SandboxHome() {
  return (
    <>
      <h1>MapAble Pay sandbox</h1>
      <p>This environment uses synthetic invoices and test integrations.</p>
      <p>Authorised test clients can review invoices and check their payment status.</p>
      <p><a href="/api/health">Check sandbox health</a></p>
    </>
  );
}
