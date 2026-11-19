import { motion } from "framer-motion";
import type { ReactNode } from "react";
import { AmbientBackground } from "./AmbientBackground";
import { Navbar } from "./Navbar";
import { RequireAuth } from "./RequireAuth";

/**
 * Coquille commune à toutes les pages privées.
 *
 * Le contenu n'est rendu qu'une fois l'identité vérifiée (RequireAuth).
 * Cela évite d'afficher des données fictives ou vides à un visiteur non
 * connecté, et garantit que le sélecteur d'identité serveur fait foi.
 */
export function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen text-foreground selection:bg-primary/30">
      <AmbientBackground />
      <RequireAuth>
        <Navbar variant="app" />
        <motion.main
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, ease: [0.32, 0.72, 0, 1] }}
          className="max-w-7xl mx-auto px-6 py-12"
        >
          {children}
        </motion.main>
      </RequireAuth>
    </div>
  );
}
