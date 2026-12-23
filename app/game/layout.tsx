import type { Metadata } from 'next';
import { GameDemoGate } from '@/components/game/GameDemoGate';
import './game.css';

export const metadata: Metadata = {
  title: 'Village Arena',
  description:
    'Village Arena — original 3v3 fighter duels on Anime Village. Ranked Forge, Quick Duel, and Private Gate.',
  alternates: { canonical: '/game' },
};

export default function GameLayout({ children }: { children: React.ReactNode }) {
  return <GameDemoGate>{children}</GameDemoGate>;
}
