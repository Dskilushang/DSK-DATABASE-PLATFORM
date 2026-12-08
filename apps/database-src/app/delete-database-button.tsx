"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { deleteDatabaseAction } from "@/app/actions";

export function DeleteDatabaseButton({ databaseId, name }: { databaseId: number; name: string }) {
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  return (
    <button
      type="button"
      className="btn btn-danger"
      disabled={pending}
      onClick={() => {
        if (!window.confirm(`Supprimer la base « ${name} » et toutes ses données ?`)) return;
        startTransition(async () => {
          await deleteDatabaseAction(databaseId);
          router.refresh();
        });
      }}
    >
      {pending ? "Suppression…" : "Supprimer"}
    </button>
  );
}
