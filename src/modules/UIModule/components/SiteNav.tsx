import { useEffect, useState } from "react";
import {
  FolderGit2,
  LayoutDashboard,
  Menu,
  MessagesSquare,
  Server,
  X,
} from "lucide-react";
import { Drawer } from "vaul";

const links = [
  { title: "Dashboard", href: "/", icon: LayoutDashboard },
  { title: "AI relace", href: "/ai", icon: MessagesSquare },
  { title: "Projekty", href: "/projects", icon: FolderGit2 },
  { title: "Server", href: "/server", icon: Server },
];

function Navigation({ section }: { section: string }) {
  return (
    <nav aria-label="Hlavní navigace" className="workspace-nav">
      {links.map(({ title, href, icon: Icon }) => (
        <a
          key={href}
          href={href}
          aria-current={section === href ? "page" : undefined}
        >
          <Icon size={20} aria-hidden />
          {title}
        </a>
      ))}
    </nav>
  );
}

// Keep the live connection badge and Astro's theme and logout listeners intact.
function mountStatus(container: HTMLDivElement | null) {
  const status = document.getElementById("workspace-status");
  const header = status?.parentElement;
  if (!container || !status || !header) return;
  container.append(status);
  return () => {
    header.append(status);
  };
}

export default function SiteNav({ section }: { section: string }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const mobile = matchMedia("(max-width: 48rem)");
    const close = () => setOpen(false);
    mobile.addEventListener("change", close);
    return () => mobile.removeEventListener("change", close);
  }, []);

  return (
    <>
      <div className="desktop-nav" id="workspace-nav">
        <Navigation section={section} />
      </div>
      <Drawer.Root
        direction="right"
        open={open}
        onOpenChange={setOpen}
        autoFocus
      >
        <Drawer.Trigger
          id="session-menu"
          className="btn btn-ghost btn-square"
          aria-label="Otevřít navigaci"
        >
          <Menu size={25} aria-hidden />
        </Drawer.Trigger>
        <Drawer.Portal>
          <Drawer.Overlay className="workspace-overlay" />
          <Drawer.Content
            className="site-nav-drawer"
            aria-describedby={undefined}
          >
            <div className="panel-heading">
              <Drawer.Title>Navigace</Drawer.Title>
              <Drawer.Close
                className="btn btn-ghost btn-square"
                aria-label="Zavřít navigaci"
              >
                <X size={22} aria-hidden />
              </Drawer.Close>
            </div>
            <Navigation section={section} />
            <div className="site-nav-footer" ref={mountStatus} />
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>
    </>
  );
}
