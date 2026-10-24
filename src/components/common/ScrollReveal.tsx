'use client';

import React, { useEffect, useRef, useState, ElementType } from 'react';

export interface ScrollRevealProps {
  children: React.ReactNode;
  variant?: 'up' | 'scale' | 'fade';
  delay?: 75 | 150 | 225 | 300 | 375 | 450;
  className?: string;
  as?: ElementType;
  threshold?: number;
  rootMargin?: string;
  triggerOnce?: boolean;
}

export default function ScrollReveal({
  children,
  variant = 'up',
  delay,
  className = '',
  as: Component = 'div',
  threshold = 0.1,
  rootMargin = '0px 0px -40px 0px',
  triggerOnce = true,
}: ScrollRevealProps) {
  const [isRevealed, setIsRevealed] = useState(false);
  const elementRef = useRef<HTMLElement>(null);

  useEffect(() => {
    // If IntersectionObserver is not supported, reveal immediately
    if (typeof window === 'undefined' || !('IntersectionObserver' in window)) {
      setIsRevealed(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            setIsRevealed(true);
            if (triggerOnce && elementRef.current) {
              observer.unobserve(elementRef.current);
            }
          } else if (!triggerOnce) {
            setIsRevealed(false);
          }
        });
      },
      {
        threshold,
        rootMargin,
      }
    );

    const el = elementRef.current;
    if (el) {
      observer.observe(el);
    }

    return () => {
      if (el) {
        observer.unobserve(el);
      }
    };
  }, [threshold, rootMargin, triggerOnce]);

  const variantClass =
    variant === 'scale'
      ? 'reveal-scale-init'
      : variant === 'fade'
      ? 'reveal-fade-init'
      : 'reveal-init';

  const delayClass = delay ? `delay-${delay}` : '';

  return (
    <Component
      ref={elementRef}
      className={`${variantClass} ${isRevealed ? 'revealed' : ''} ${delayClass} ${className}`.trim()}
    >
      {children}
    </Component>
  );
}
