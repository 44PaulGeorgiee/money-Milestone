import type { Metadata } from "next";
import Dashboard from "../components/dashboard";

export const metadata: Metadata = {
  title: "M.O.N.E.Y. Milestones | Your financial plan",
  description:
    "Set your financial baseline, track the M.O.N.E.Y. milestones, and forecast your path to financial independence.",
};

export default function Home() {
  return <Dashboard />;
}
