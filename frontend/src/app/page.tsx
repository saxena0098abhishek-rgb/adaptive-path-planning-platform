import Link from "next/link";
import { ArrowRight, Bot, Map, Radar, ShieldAlert } from "lucide-react";

export default function LandingPage() {
  return (
    <section className="space-y-8 pb-12">
      <div className="panel overflow-hidden p-6 md:p-10">
        <p className="text-sm uppercase tracking-[0.2em] text-accent-400">Engineering Project Platform</p>
        <h1 className="mt-3 max-w-3xl font-display text-3xl font-semibold leading-tight text-white md:text-5xl">
          Adaptive Path Planning and Collision Avoidance for Autonomous Vehicles on Unstructured Indian Roads
        </h1>
        <p className="mt-4 max-w-2xl text-sm text-slate-300 md:text-base">
          Mobile-first road safety navigation with hazard-aware route guidance and a connected autonomous-driving laboratory covering perception, fusion, tracking, prediction, planning, and collision avoidance.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link href="/dashboard" className="touch-btn rounded-xl bg-accent-500 px-4 py-3 font-semibold text-slate-950">
            Open Dashboard
          </Link>
          <Link href="/lab" className="touch-btn rounded-xl border border-white/20 px-4 py-3 font-semibold text-white">
            Open Autonomous Lab
          </Link>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        {[
          { title: "Road Safety Map", icon: Map, text: "Live hazards, route risk, and advisory alerts." },
          { title: "AI Hazard Detection", icon: Bot, text: "Upload/capture images with model-aware detection status." },
          { title: "Collision Avoidance", icon: ShieldAlert, text: "Simulation-grade planning and emergency state transitions." },
          { title: "Sensor Fusion", icon: Radar, text: "Camera + simulated radar/lidar fusion with uncertainty." },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <article key={item.title} className="panel p-4">
              <Icon className="h-5 w-5 text-accent-400" />
              <h2 className="mt-3 font-display text-lg">{item.title}</h2>
              <p className="mt-2 text-sm text-slate-300">{item.text}</p>
              <ArrowRight className="mt-4 h-4 w-4 text-slate-400" />
            </article>
          );
        })}
      </div>
    </section>
  );
}
