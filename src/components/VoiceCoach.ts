/**
 * Vietnamese Real-Time Voice Coach using Browser Web Speech API (speechSynthesis).
 * Essential accessibility feature for post-stroke / elderly patients who cannot read
 * small text on screen while performing physical therapy movements.
 */

export class VietnameseVoiceCoach {
  private enabled = true;
  private lastSpokenAt = 0;
  private lastMessage = '';
  private minCooldownMs = 3200;

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  speak(message: string, priority: 'normal' | 'urgent' = 'normal'): void {
    if (!this.enabled || typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return;
    }

    const now = Date.now();
    const cooldown = priority === 'urgent' ? 2200 : this.minCooldownMs;
    if (message === this.lastMessage && now - this.lastSpokenAt < cooldown * 1.8) {
      return;
    }
    if (priority !== 'urgent' && now - this.lastSpokenAt < cooldown) {
      return;
    }

    try {
      if (priority === 'urgent') {
        window.speechSynthesis.cancel();
      }
      const utter = new SpeechSynthesisUtterance(message);
      utter.lang = 'vi-VN';
      utter.rate = 0.94; // Slightly slower & clearer for elderly patients
      utter.pitch = 1.0;

      const voices = window.speechSynthesis.getVoices();
      const viVoice = voices.find((v) => v.lang.toLowerCase().startsWith('vi'));
      if (viVoice) {
        utter.voice = viVoice;
      }

      window.speechSynthesis.speak(utter);
      this.lastSpokenAt = now;
      this.lastMessage = message;
    } catch {
      // Gracefully ignore if browser blocks autoplay speech prior to user interaction
    }
  }

  stop(): void {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }
}
