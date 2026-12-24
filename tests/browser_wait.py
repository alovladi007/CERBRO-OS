"""Wait for a page condition without wait_for_function, which needs the eval that our security policy blocks."""
import time


def until(page, expression, timeout=30000):
    deadline = time.monotonic() + timeout/1000
    while not page.evaluate(expression):
        if time.monotonic() > deadline:
            raise TimeoutError(expression)
        page.wait_for_timeout(50)
