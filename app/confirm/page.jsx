import EmailTokenAction from "../../components/EmailTokenAction";

export const metadata = {
  title: "Confirm your subscription | The AI Fact",
  robots: { index: false, follow: false },
};

export default function ConfirmPage() {
  return <EmailTokenAction functionName="confirm-subscription" workingText="Confirming your subscription" />;
}
