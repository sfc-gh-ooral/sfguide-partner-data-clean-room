import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="card card-pad max-w-[560px]">
      <div className="eyebrow mb-1">Not found</div>
      <h1 className="h1">This page isn&apos;t in the room</h1>
      <p className="text-2 mt-1.5">The address may be mistyped, or the page moved. The example has four steps: Setup, Overlap, Lift and Activation.</p>
      <Link href="/" className="btn btn-room mt-4">Back to Setup</Link>
    </div>
  );
}
