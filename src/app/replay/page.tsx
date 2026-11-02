import { Classroom } from "@/components/classroom";

// The free entrance: every session created here is a replay session and can never call a provider.
export default function ReplayPage() {
  return <Classroom mode="replay" />;
}
