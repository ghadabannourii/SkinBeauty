import { Link } from "@tanstack/react-router";
import { LogOut } from "lucide-react";
import { logout as keycloakLogout } from "@/lib/keycloak";
import { useAuth } from "@/hooks/use-auth";
import { ThemeToggle } from "./ThemeToggle";

const links = [
  { to: "/dashboard", label: "Dashboard" },
  { to: "/routine", label: "Ritual" },
  { to: "/analysis", label: "Analysis" },
  { to: "/chat", label: "Chat" },
  { to: "/subscription", label: "Premium" },
  { to: "/notifications", label: "Notes" },
  { to: "/settings", label: "Settings" },
] as const;

export function Navbar({ variant = "marketing" }: { variant?: "marketing" | "app" }) {
  const { isAdmin } = useAuth();

  /**
   * Déconnexion : on révoque le refresh token puis on force un rechargement
   * complet. Les tokens vivent en mémoire (module keycloak.ts) : un reload
   * garantit que TOUTES les instances de useAuth et le garde de route
   * repartent d'un état propre, sans état fantôme « connecté ».
   */
  const handleLogout = async () => {
    await keycloakLogout();
    window.location.assign("/auth");
  };

  return (
    <nav className="sticky top-0 z-50 px-6 py-4 flex justify-between items-center backdrop-blur-xl bg-background/60 border-b border-border">
      <Link to="/" className="flex items-center gap-2 group">
        <span className="text-xl font-serif italic font-semibold tracking-tight">
          Skin<span className="text-rose">Beauty</span>
        </span>
        <span className="size-1.5 rounded-full bg-rose animate-pulse" />
      </Link>
      <div className="flex items-center gap-6">
        {variant === "app" ? (
          <div className="hidden md:flex gap-6 text-sm font-medium text-muted-foreground">
            {links.map((l) => (
              <Link
                key={l.to}
                to={l.to}
                className="hover:text-foreground transition-colors"
                activeProps={{ className: "text-foreground" }}
              >
                {l.label}
              </Link>
            ))}
            {/* Masquage UI seulement : les endpoints admin revérifient le rôle. */}
            {isAdmin && (
              <Link
                to="/admin"
                className="hover:text-foreground transition-colors"
                activeProps={{ className: "text-foreground" }}
              >
                Admin
              </Link>
            )}
          </div>
        ) : (
          <div className="hidden md:flex gap-6 text-sm font-medium text-muted-foreground">
            <a href="#science" className="hover:text-foreground transition-colors">
              The Science
            </a>
            <a href="#ritual" className="hover:text-foreground transition-colors">
              Rituals
            </a>
            <a href="#testimonials" className="hover:text-foreground transition-colors">
              Community
            </a>
          </div>
        )}
        <ThemeToggle />
        {variant === "app" ? (
          <button
            type="button"
            onClick={() => void handleLogout()}
            aria-label="Se déconnecter"
            title="Se déconnecter"
            className="flex items-center gap-2 rounded-full border border-border px-4 py-2 text-xs font-medium tracking-wider text-muted-foreground transition-colors hover:border-rose/40 hover:text-rose"
          >
            <LogOut className="size-3.5" />
            LOGOUT
          </button>
        ) : (
          <Link
            to="/auth"
            className="px-5 py-2 bg-foreground text-background rounded-full text-xs font-medium tracking-wider hover:scale-105 transition-transform shadow-sm"
          >
            ENTER
          </Link>
        )}
      </div>
    </nav>
  );
}
