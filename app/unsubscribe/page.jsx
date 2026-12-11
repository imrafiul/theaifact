import EmailTokenAction from "../../components/EmailTokenAction";

export const metadata = {
  title: "Unsubscribe | The AI Fact",
  robots: { index: false, follow: false },
};

export default function UnsubscribePage() {
  return <EmailTokenAction functionName="unsubscribe" workingText="Unsubscribing" />;
}
