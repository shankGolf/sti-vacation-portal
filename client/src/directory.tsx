import { createContext, useContext, useEffect, useState } from "react";
import { api } from "./api";
import { useAuth } from "./auth";
import type { Department, Holiday, LeaveType, Policy, Site } from "./types";

type Directory = {
  sites: Site[];
  departments: Department[];
  leaveTypes: LeaveType[];
  holidays: Holiday[];
  policies: Policy[];
  reload: () => Promise<void>;
};

const DirectoryContext = createContext<Directory | null>(null);

export function DirectoryProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [data, setData] = useState<Omit<Directory, "reload"> | null>(null);

  async function reload() {
    const next = await api<Omit<Directory, "reload">>("/api/directory");
    setData(next);
  }

  useEffect(() => {
    if (!user) {
      setData(null);
      return;
    }
    reload().catch(() => undefined);
  }, [user?.id]);

  const value: Directory = {
    sites: data?.sites ?? [],
    departments: data?.departments ?? [],
    leaveTypes: data?.leaveTypes ?? [],
    holidays: data?.holidays ?? [],
    policies: data?.policies ?? [],
    reload,
  };
  return <DirectoryContext.Provider value={value}>{children}</DirectoryContext.Provider>;
}

export function useDirectory(): Directory {
  const value = useContext(DirectoryContext);
  if (!value) throw new Error("DirectoryProvider is missing");
  return value;
}
