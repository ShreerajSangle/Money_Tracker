export default function DoorLayout({ children }: LayoutProps<"/">) {
  return <main className="grid min-h-dvh place-items-center p-4"><div className="card card-plain w-full max-w-md md:p-8">{children}</div></main>;
}
