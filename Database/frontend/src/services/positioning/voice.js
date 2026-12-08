/** Đọc hướng dẫn bằng giọng nói tiếng Việt (Web Speech API, có sẵn trên trình duyệt) */
export class VoiceGuide {
  constructor(enabled = true) {
    this.enabled = enabled && 'speechSynthesis' in window;
    this.voice = null;
    if ('speechSynthesis' in window) {
      const pick = () => { this.voice = speechSynthesis.getVoices().find((v) => v.lang?.toLowerCase().startsWith('vi')) ?? null; };
      pick();
      speechSynthesis.addEventListener?.('voiceschanged', pick);
    }
  }

  say(text) {
    if (!this.enabled || !text) return;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'vi-VN';
    if (this.voice) u.voice = this.voice;
    u.rate = 1.05;
    speechSynthesis.cancel(); // câu mới thay câu cũ
    speechSynthesis.speak(u);
  }

  cancel() {
    if ('speechSynthesis' in window) speechSynthesis.cancel();
  }
}
