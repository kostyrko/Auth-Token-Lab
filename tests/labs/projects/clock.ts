// Shared disposable sample. The expected result comes from the test, outside this client.
export const clock = `<!doctype html>
  <label>Elapsed seconds <input type="number" min="0"></label>
  <button>Check session</button>
  <output></output>
  <script>
    document.querySelector("button").onclick = () => {
      const elapsed = document.querySelector("input").valueAsNumber;
      document.querySelector("output").value =
        elapsed < 5 ? "NOT_YET" : elapsed >= 60 ? "EXPIRED" : "IN_WINDOW";
    };
  </script>`;
