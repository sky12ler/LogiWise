"use client";

import { PackageCheck, Truck } from "lucide-react";
import type { DemoRole } from "@/lib/types";
import { Logo } from "./logo";
import { ThemeToggle } from "./theme-toggle";
import { GmailSignIn } from "./gmail-sign-in";
import { Badge, Button } from "./ui";

const workspaces = [
  { role: "SME" as const, title: "I’m an Online Seller", description: "Protect customer delivery promises, detect shipping problems and make smarter cost decisions.", button: "Enter SME Workspace", icon: PackageCheck },
  { role: "LOGISTICS" as const, title: "I Manage Deliveries", description: "Prioritise delivery incidents, coordinate recovery and track resolution.", button: "Enter Logistics Workspace", icon: Truck },
];

export function RoleSelector({ onSelect }: { onSelect: (role: DemoRole) => void }) {
  return <main className="min-h-screen bg-gradient-to-b from-blue-50 via-surface to-orange-50 px-4 py-8 sm:px-8 md:py-12">
    <div className="mx-auto max-w-5xl">
      <header className="flex items-center justify-between"><Logo /><div className="flex items-center gap-2"><GmailSignIn /><ThemeToggle /><Badge tone="orange">Demo Mode</Badge></div></header>
      <div className="my-10 text-center sm:my-14">
        <h1 className="text-4xl font-black tracking-tight text-navy-950 sm:text-6xl">Welcome to LogiWise</h1>
        <p className="mt-4 text-lg font-semibold text-slate-700 sm:text-xl">Ship Smarter. Resolve Faster. Grow Stronger.</p>
      </div>
      <div className="grid gap-5 md:grid-cols-2">{workspaces.map(({ role, title, description, button, icon: Icon }) => <section key={role} className="card flex flex-col border-blue-100 p-6 sm:p-8">
        <span className="mb-5 grid h-12 w-12 place-items-center rounded-xl bg-orange-50 text-brand-600"><Icon className="h-6 w-6" /></span>
        <h2 className="text-2xl font-black">{title}</h2><p className="mb-6 mt-2 text-base text-slate-600">{description}</p>
        <Button className="mt-auto min-h-11 self-start" onClick={() => onSelect(role)}>{button}</Button>
      </section>)}</div>
      <footer className="mt-7 flex flex-wrap items-center justify-between gap-2 text-sm text-slate-600">
        <span>Demo roles are for navigation. No sign-in is required.</span>
        <button type="button" className="min-h-11 font-bold text-navy-950 underline underline-offset-4" onClick={() => onSelect("ADMIN")}>Admin workspace</button>
      </footer>
    </div>
  </main>;
}
