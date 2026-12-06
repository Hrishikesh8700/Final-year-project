import React, { useState } from 'react';
import { ShieldAlert, Info, X } from 'lucide-react';

interface DisclaimerBannerProps {
  type?: 'ai-detection' | 'medication-acknowledgement' | 'prototype-notice';
  text?: string;
  dismissible?: boolean;
}

export const DisclaimerBanner: React.FC<DisclaimerBannerProps> = ({
  type = 'prototype-notice',
  text,
  dismissible = true,
}) => {
  const [dismissed, setDismissed] = useState(false);

  if (dismissed) return null;

  const defaultTexts = {
    'prototype-notice': 'Healthcare Prototype Notice: For evaluation only. Clinical and memory models are simulated with local sample data.',
    'ai-detection': 'AI Clinical Notice: Detected events represent unverified sensor predictions. Always perform physical on-site verification before clinical decisions.',
    'medication-acknowledgement': 'Adherence Notice: "I\'ve taken it" records patient self-reported acknowledgement; optical detection alone does not verify ingestion.',
  };

  const content = text || defaultTexts[type];

  return (
    <div className="bg-[#EEEAFE] border border-[#D9D2FC] rounded-xl px-4 py-2.5 text-xs text-[#25264A] flex items-center justify-between gap-3 shadow-xs">
      <div className="flex items-center gap-2.5">
        <Info className="w-4 h-4 text-[#3538CD] shrink-0" />
        <span className="font-medium">{content}</span>
      </div>
      {dismissible && (
        <button
          onClick={() => setDismissed(true)}
          className="text-[#77778A] hover:text-[#25264A] p-1 rounded-md transition-colors"
          aria-label="Dismiss disclaimer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
};
