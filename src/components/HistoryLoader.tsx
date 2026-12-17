import { useEffect } from 'react';

export default function HistoryLoader({ onLoad }: { onLoad: () => void }) {
  useEffect(() => { onLoad(); }, [onLoad]);
  return (
    <div role="status" className="min-h-screen flex items-center justify-center text-sm text-gray-600">
      正在读取历史账单…
    </div>
  );
}
