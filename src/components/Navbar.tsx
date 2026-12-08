import { Button } from "@/components/ui/button";
import { ThemeToggle } from "@/components/ThemeToggle";
import { Menu, X, ArrowRight } from "lucide-react";
import { useNavigate, useLocation } from "react-router-dom";
import { useState, useEffect } from "react";
import { SeasonalOffer } from "@/components/landing/SeasonalOffer";

// Use public path for maximum compatibility across all devices
const LOGO_URL = "/outreign-logo-small.webp";

export const Navbar = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isScrolled, setIsScrolled] = useState(false);

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsMenuOpen(false);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, []);

  useEffect(() => {
    const handleScroll = () => {
      setIsScrolled(window.scrollY > 20);
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  const handleNavigation = (path: string) => {
    if (path.startsWith('#')) {
      if (location.pathname !== '/') {
        navigate('/');
        setTimeout(() => {
          requestAnimationFrame(() => {
            const element = document.querySelector(path);
            element?.scrollIntoView({ behavior: 'smooth' });
          });
        }, 100);
      } else {
        requestAnimationFrame(() => {
          const element = document.querySelector(path);
          element?.scrollIntoView({ behavior: 'smooth' });
        });
      }
    } else {
      navigate(path);
    }
    setIsMenuOpen(false);
  };

  const navLinks = [
    { label: "Features", path: "#features" },
    { label: "AI SDR", path: "/ai-sdr-agent" },
    { label: "MCP", path: "/connect" },
    { label: "Pricing", path: "/pricing" },
    
    { label: "Partners", path: "/partners" },
    { label: "Blog", path: "/blog" },
    { label: "Help", path: "/help" },
  ];

  return (
    <>
      {/* Global SVG noise filter — referenced as url(#c3-noise) by animate-shiny headings */}
      <svg style={{ position: "absolute", width: 0, height: 0 }} aria-hidden="true">
        <defs>
          <filter id="c3-noise">
            <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves={2} stitchTiles="stitch" />
            <feColorMatrix type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 0.35 0" />
            <feComposite in2="SourceGraphic" operator="in" result="noise" />
            <feBlend in="SourceGraphic" in2="noise" mode="multiply" />
          </filter>
        </defs>
      </svg>
    <nav
      className={`marketing-header fixed left-0 right-0 z-50 transition-colors duration-300 ${isScrolled ? 'is-scrolled' : ''} ${isMenuOpen ? 'is-open' : ''}`}
      role="navigation"
      aria-label="Main navigation"
    >
      {(location.pathname === "/" || location.pathname === "/index") && <SeasonalOffer />}
      <div className="container mx-auto px-4 sm:px-6">
        <div className="max-w-[1120px] mx-auto">
          <div className="flex h-16 items-center justify-between gap-3">

            {/* Logo */}
            <div
              className="flex items-center gap-2 sm:gap-2.5 cursor-pointer flex-shrink-0"
              onClick={() => navigate('/')}
              role="link"
              tabIndex={0}
              onKeyDown={(e) => e.key === 'Enter' && navigate('/')}
              aria-label="OutReign home"
            >
              <>
                <img
                  src={LOGO_URL}
                  alt="OutReign Logo"
                  className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg object-contain"
                  width={32}
                  height={32}
                  loading="eager"
                  fetchPriority="high"
                />
                <span className="text-base sm:text-lg font-semibold whitespace-nowrap">
                  <span className="text-foreground">Out</span>
                  <span className="text-primary">Reign</span>
                </span>
              </>
            </div>

            {/* Desktop Navigation */}
            <div className="hidden md:flex items-center gap-0.5">
              {navLinks.map((link) => (
                <button
                  key={link.label}
                  onClick={() => handleNavigation(link.path)}
                  className="px-3 lg:px-4 min-h-[40px] text-sm transition-colors rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/50 text-foreground/70 hover:text-foreground/85"
                >
                  {link.label}
                </button>
              ))}
            </div>

            {/* CTA Buttons */}
            <div className="flex items-center gap-2 sm:gap-3">
              {/* Light/dark display toggle */}
              <div className="hidden md:block"><ThemeToggle /></div>
              <Button className="h-9 rounded-full px-4 text-xs font-semibold md:hidden" onClick={() => handleNavigation("/auth?mode=signup")}>Start free</Button>

              {/* De-emphasized Login */}
              <button
                className="hidden md:inline-flex items-center min-h-[40px] px-2 text-sm transition-colors text-foreground/65 hover:text-foreground/80"
                onClick={() => navigate("/auth")}
              >
                Log in
              </button>

              {/* Primary CTA — pill button */}
              <button
                className="hidden md:inline-flex items-center gap-1.5 px-5 rounded-full text-sm font-semibold text-white cta-pill-glow"
                style={{
                  height: '40px',
                  background: 'linear-gradient(135deg, hsl(261 75% 60%) 0%, hsl(261 75% 50%) 100%)',
                }}
                onClick={() => navigate("/auth?mode=signup")}
              >
                Sign up
                <ArrowRight className="w-3.5 h-3.5" />
              </button>

              {/* Mobile menu button */}
              <Button
                variant="ghost"
                size="icon"
                className="h-10 w-10 rounded-lg border border-border bg-secondary/50 text-foreground md:hidden"
                onClick={() => setIsMenuOpen(!isMenuOpen)}
                aria-expanded={isMenuOpen}
                aria-controls="mobile-site-navigation"
                aria-label={isMenuOpen ? "Close menu" : "Open menu"}
              >
                {isMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
              </Button>
            </div>

          </div>
        </div>
      </div>

      {/* Mobile Menu */}
      {isMenuOpen && <div id="mobile-site-navigation" className="marketing-mobile-menu max-h-[calc(100dvh-9rem-env(safe-area-inset-top,0px))] overflow-y-auto border-t border-border bg-background md:hidden">
          <div className="container mx-auto px-5 pb-5 pt-2">
            {navLinks.map((link) => (
              <Button
                variant="ghost"
                key={link.label}
                onClick={() => handleNavigation(link.path)}
                className="h-12 w-full justify-between rounded-none border-b border-border/50 px-1 text-base font-medium text-foreground hover:bg-secondary/50"
              >
                {link.label}
                <ArrowRight className="h-4 w-4 text-primary" aria-hidden="true" />
              </Button>
            ))}
            <div className="mt-4 flex items-center justify-between">
              <Button
                variant="outline"
                className="h-10 rounded-full px-6 font-medium"
                onClick={() => { navigate("/auth"); setIsMenuOpen(false); }}
              >
                Log in
              </Button>
              <div className="flex items-center gap-2 text-xs text-foreground"><span>Appearance</span><ThemeToggle /></div>
            </div>
          </div>
      </div>}
    </nav>
    </>
  );
};
