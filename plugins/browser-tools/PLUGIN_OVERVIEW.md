Read and control the built-in Pult browser directly from your agent. The agent can see page and iframe structure, inspect an element, click buttons and fill fields without writing a browser script.

Browser Tools ships enabled with Pult. It uses the tabs and signed-in browser profile belonging to the current thread. You can take over a controlled tab at any time.

The agent can also read the page's console errors, exceptions and failed requests.

Turn on the interface check for a project, and agents in new threads open the page after they change the interface, look at it, fix what they broke and attach an image to the reply. Start the application yourself: the check does not start it.

The agent receives a fresh page snapshot after each click or fill. Old element references are rejected after navigation or another snapshot. Ending the thread turn releases browser control and preserves your tabs.
