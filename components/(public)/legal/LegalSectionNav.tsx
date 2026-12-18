'use client'

import { useEffect, useState } from 'react'
import { cn } from '@/lib/utils'

export type LegalSection = { id: string; title: string }

/**
 * Sticky table of contents with scroll-spy for the legal pages.
 * The only interactive part of those pages, so the page content itself
 * stays a server component.
 */
export function LegalSectionNav({ sections }: { sections: readonly LegalSection[] }) {
  const [activeSection, setActiveSection] = useState(sections[0]?.id ?? '')

  useEffect(() => {
    // Section tops are measured once (and on resize), not on every scroll
    // event; scroll work runs at most once per animation frame.
    let sectionTops: { id: string; top: number }[] = []
    let frame = 0

    const measure = () => {
      sectionTops = sections.flatMap((section) => {
        const element = document.getElementById(section.id)
        if (!element) return []
        return [{ id: section.id, top: element.getBoundingClientRect().top + window.scrollY }]
      })
    }

    const update = () => {
      frame = 0
      const scrollPosition = window.scrollY + 150
      for (let i = sectionTops.length - 1; i >= 0; i--) {
        if (sectionTops[i].top <= scrollPosition) {
          setActiveSection(sectionTops[i].id)
          break
        }
      }
    }

    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(update)
    }

    const handleResize = () => {
      measure()
      schedule()
    }

    measure()
    window.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', handleResize)
    return () => {
      window.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', handleResize)
      if (frame) window.cancelAnimationFrame(frame)
    }
  }, [sections])

  const scrollToSection = (id: string) => {
    const element = document.getElementById(id)
    if (element) {
      const offset = 100
      const elementPosition = element.getBoundingClientRect().top
      const offsetPosition = elementPosition + window.pageYOffset - offset

      window.scrollTo({
        top: offsetPosition,
        behavior: 'smooth',
      })
    }
  }

  return (
    <aside className="hidden lg:block w-64 xl:w-72 flex-shrink-0 sticky top-20 h-[calc(100vh-5rem)] overflow-y-auto border-r border-border bg-background">
      <nav className="p-6">
        <h3 className="text-sm font-semibold text-foreground mb-4">Table of Contents</h3>
        <ul className="space-y-2">
          {sections.map((section) => (
            <li key={section.id}>
              <button
                onClick={() => scrollToSection(section.id)}
                className={cn(
                  'w-full text-left px-3 py-2 rounded-md text-sm transition-colors',
                  activeSection === section.id
                    ? 'bg-primary/10 text-primary font-medium'
                    : 'text-muted-foreground hover:text-foreground hover:bg-accent'
                )}
              >
                {section.title}
              </button>
            </li>
          ))}
        </ul>
      </nav>
    </aside>
  )
}
