import React from 'react';
import {motion} from 'motion/react';
import {ArrowUpRight, type LucideIcon} from 'lucide-react';

interface StatsCardProps {
  title: string;
  value: string | number;
  detail: string;
  icon: LucideIcon;
  gradient: string;
  tone?: 'emerald' | 'sky' | 'amber' | 'rose';
}

const TONE_CLASSES: Record<NonNullable<StatsCardProps['tone']>, string> = {
  emerald: 'text-emerald-400',
  sky: 'text-sky-400',
  amber: 'text-amber-400',
  rose: 'text-rose-400',
};

export const StatsCard: React.FC<StatsCardProps> = ({
  title,
  value,
  detail,
  icon: Icon,
  gradient,
  tone = 'emerald',
}) => {
  return (
    <motion.div
      whileHover={{y: -5}}
      transition={{duration: 0.18, ease: [0.16, 1, 0.3, 1]}}
      className="glass-card rounded-2xl p-5 sm:p-6"
    >
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-sm text-white/60 truncate">{title}</p>
          <h2 className="mt-1.5 text-2xl font-bold text-white tabular-nums tracking-tight">
            {value}
          </h2>
          <p className={`mt-2 flex items-center gap-1 text-xs sm:text-sm font-medium ${TONE_CLASSES[tone]}`}>
            <ArrowUpRight className="h-4 w-4 shrink-0" />
            <span className="truncate">{detail}</span>
          </p>
        </div>
        <div
          className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br ${gradient} text-white shadow-lg`}
        >
          <Icon className="h-5 w-5" />
        </div>
      </div>
    </motion.div>
  );
};
