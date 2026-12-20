'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { motion, useReducedMotion } from 'framer-motion';

export default function PageTransition({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const prefersReducedMotion = useReducedMotion();

  useEffect(() => {
    try {
      window.scrollTo({
        top: 0,
        behavior: 'instant' as ScrollBehavior,
      });

      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
    } catch {
      /* SSR safety */
    }
  }, [pathname]);

  return (
    <motion.div
      key={pathname}
      initial={
        prefersReducedMotion
          ? false
          : {
              opacity: 0,
              y: 5,
            }
      }
      animate={{
        opacity: 1,
        y: 0,
      }}
      transition={{
        duration: prefersReducedMotion ? 0 : 0.18,
        ease: [0.22, 1, 0.36, 1],
      }}
    >
      {children}
    </motion.div>
  );
}
