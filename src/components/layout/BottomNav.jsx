import { NavLink } from 'react-router-dom'
import { Ellipsis } from 'lucide-react'
import { cn } from '@/utils/cn'
import { NAV_ITEMS } from './Sidebar'

// The four screens used most, within thumb reach. Everything else opens from "More" (the side menu).
const SHORT = { '/': 'Home', '/students': 'Students', '/arena': 'Arena', '/payments': 'Payments' }
const item = 'flex min-h-14 flex-col items-center justify-center gap-0.5 text-caption font-medium'

export default function BottomNav({ onMore }) {
  return (
    <nav aria-label="Quick navigation" className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-5 border-t border-border bg-surface pb-[env(safe-area-inset-bottom)] md:hidden print:hidden">
      {NAV_ITEMS.filter((n) => SHORT[n.to]).map(({ to, icon: Icon, end }) => (
        <NavLink key={to} to={to} end={end} className={({ isActive }) => cn(item, isActive ? 'text-primary' : 'text-text-secondary')}>
          <Icon size={20} />
          {SHORT[to]}
        </NavLink>
      ))}
      <button type="button" onClick={onMore} className={cn(item, 'text-text-secondary')}>
        <Ellipsis size={20} />
        More
      </button>
    </nav>
  )
}
