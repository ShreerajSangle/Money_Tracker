import {
  Car, Circle, Clapperboard, Coffee, CreditCard, Droplet, Dumbbell, Gift, GraduationCap, HeartPulse, House, Laptop, Music, PawPrint, Plane, ReceiptText,
  ShieldCheck, Shirt, ShoppingBag, ShoppingBasket, Smartphone, Sofa, Target, TrainFront, Tv, Umbrella, Utensils, Wifi, Zap, type LucideIcon,
} from "lucide-react";
import type { IconName } from "./icon-names";

export const icons: Record<IconName, LucideIcon> = {
  utensils: Utensils, coffee: Coffee, clapperboard: Clapperboard, train: TrainFront, car: Car, house: House, gift: Gift, shirt: Shirt, heart: HeartPulse, music: Music,
  zap: Zap, wifi: Wifi, dumbbell: Dumbbell, shield: ShieldCheck, droplet: Droplet, phone: Smartphone, tv: Tv, receipt: ReceiptText, target: Target, plane: Plane,
  laptop: Laptop, umbrella: Umbrella, "credit-card": CreditCard, sofa: Sofa, "graduation-cap": GraduationCap, paw: PawPrint, bag: ShoppingBag, basket: ShoppingBasket, circle: Circle,
};

export function ItemIcon({ icon, color, size = 18 }: { icon?: string; color?: string; size?: number }) {
  const Icon = icons[icon as IconName] ?? Circle;
  const tint = color ? `var(--${color})` : "var(--ink-soft)";
  return (
    <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-xl" style={{ color: tint, background: `color-mix(in oklab, ${tint} 16%, var(--raised))` }}>
      <Icon size={size} strokeWidth={2} />
    </span>
  );
}
