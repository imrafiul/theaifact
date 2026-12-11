// Phase 3 Stage 03 central admin overview (local only, not wired into
// production navigation). Receives the aggregateDashboard JSON as props.
export default function CatalogGrowthAdmin({ data }) {
  if (!data) return <p>No catalog growth data yet.</p>;
  const rows = [
    ["Published tools", data.publishedTools],
    ["Newly discovered", data.discovered],
    ["Pending verification", data.pendingVerification],
    ["Detected pricing changes", data.detectedPricingChanges],
    ["Outdated records", data.outdatedRecords],
    ["Failed verifications", data.failedVerifications],
    ["Missing website", data.missingWebsite],
    ["Missing logo", data.missingLogo],
    ["Publication queue", data.publicationQueue],
    ["Automation health", data.automationHealth?.status],
  ];
  return (
    <section>
      <h2>Catalog growth</h2>
      <table>
        <tbody>
          {rows.map(([label, value]) => (
            <tr key={label}><td>{label}</td><td>{value ?? "unknown"}</td></tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
