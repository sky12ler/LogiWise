"use client";
import { ArrowRight, Building2, ShieldCheck, ShoppingBag, Sparkles } from "lucide-react";
import type { DemoRole } from "@/lib/types";
import { Logo } from "./logo";

const roles = [
  { role: "SME" as const, title: "SME / Online Seller", org: "HappyMart Store", text: "Verify dispatch readiness, correct order exceptions, and compare couriers when needed.", icon: ShoppingBag },
  { role: "LOGISTICS" as const, title: "Logistics Operations", org: "SwiftTrack Logistics", text: "Prioritise delivery exceptions, assign cases, and track every resolution action.", icon: Building2 },
  { role: "ADMIN" as const, title: "Admin / System Operations", org: "LogiWise Admin", text: "Monitor persisted activity, review safeguards, and inspect integration readiness.", icon: ShieldCheck },
];

export function RoleSelector({ onSelect }: { onSelect: (role: DemoRole) => void }) {
  return <main className="relative min-h-screen overflow-hidden bg-navy-950 px-5 py-8 text-white sm:px-8 lg:px-16">
    <div className="absolute -right-40 -top-48 h-[34rem] w-[34rem] rounded-full bg-brand-500/20 blur-3xl" />
    <div className="absolute -bottom-48 -left-32 h-[30rem] w-[30rem] rounded-full bg-blue-500/10 blur-3xl" />
    <div className="relative mx-auto max-w-7xl">
      <header className="flex items-center justify-between"><div className="rounded-2xl bg-white px-4 py-2"><Logo /></div><span className="chip border border-white/15 bg-white/5 text-white"><Sparkles className="h-3.5 w-3.5" /> Demo Mode</span></header>
      <section className="py-16 text-center lg:py-24"><p className="mb-4 text-sm font-bold uppercase tracking-[.25em] text-brand-500">Logistics intelligence, made practical</p><h1 className="mx-auto max-w-4xl text-4xl font-black leading-tight sm:text-6xl">Ship smarter. Resolve faster. <span className="text-brand-500">Grow stronger.</span></h1><p className="mx-auto mt-6 max-w-2xl text-lg leading-8 text-slate-300">A working decision-support prototype for Malaysian SMEs and logistics operations. Choose a demo workspace to begin.</p></section>
      <section className="grid gap-5 lg:grid-cols-3">{roles.map(({ role, title, org, text, icon: Icon }) => <button key={role} onClick={() => onSelect(role)} className="group rounded-3xl border border-white/10 bg-white/[.06] p-7 text-left backdrop-blur transition hover:-translate-y-1 hover:border-brand-500 hover:bg-white/[.1]">
        <span className="mb-8 grid h-12 w-12 place-items-center rounded-2xl bg-brand-500 text-white"><Icon className="h-6 w-6" /></span><p className="text-sm font-bold text-brand-500">{org}</p><h2 className="mt-1 text-2xl font-black">{title}</h2><p className="mt-3 min-h-20 leading-7 text-slate-300">{text}</p><span className="mt-6 flex items-center justify-between border-t border-white/10 pt-5 font-bold">Enter {role === "SME" ? "SME" : role === "LOGISTICS" ? "Logistics" : "Admin"} Dashboard <ArrowRight className="h-5 w-5 transition group-hover:translate-x-1" /></span>
      </button>)}</section>
      <p className="mt-10 text-center text-sm text-slate-400">Demo role selection is for navigation only and is not a security or authorisation mechanism.</p>
    </div>
  </main>;
}
