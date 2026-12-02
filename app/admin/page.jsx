import AdminDashboard from "../../components/AdminDashboard";

export const metadata = {
  title: "Admin: The AI Fact",
  description: "Admin dashboard for theaifact.com. Sign in required.",
  robots: { index: false, follow: false },
};

export default function AdminPage() {
  return <AdminDashboard />;
}
