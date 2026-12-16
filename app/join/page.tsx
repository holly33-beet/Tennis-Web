import type { Metadata } from "next";
import { MemberSignup } from "@/components/member-signup";

export const metadata: Metadata = { title: "Session sign-up · WTC" };

// Public page for club members to sign up for next week's sessions (Holly, 2026-12-16).
// The exec-only Sign up page (/progress) stays as it is and lists these sign-ups too.
export default function Join() {
  return (
    <main className="ms">
      <h1>Session sign-up.</h1>
      <p className="lede">Pick your sessions for next week. Members only, max 2 hours a week.</p>
      <MemberSignup />
    </main>
  );
}
