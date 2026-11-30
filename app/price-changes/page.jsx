import meta from "../../data/meta.json";

export const metadata = {
  title: "Price Changes: Verified AI Tool Price and Free-Plan Changes",
  description:
    "A dated feed of verified price and free-plan changes across the directory, logged at each monthly refresh.",
};

export default function PriceChanges() {
  const updates = meta.updates || [];
  return (
    <>
      <h1>Price Changes</h1>
      <p>
        Every verified price or free-plan change in the directory, logged with
        its date. The directory re-checks prices and free limits monthly,
        starting 1 Dec 2026.
      </p>
      {updates.length === 0 ? (
        <p>No verified changes logged yet.</p>
      ) : (
        <ul>
          {updates.map((u, i) => (
            <li key={i}>
              {u.date ? `${u.date}: ` : ""}
              {u.change || u.text || JSON.stringify(u)}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
