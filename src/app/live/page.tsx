import { Classroom } from "@/components/classroom";

// The paid entrance: every session created here is a live session and every lesson is billed.
export default function LivePage() {
  return <Classroom mode="live" />;
}
