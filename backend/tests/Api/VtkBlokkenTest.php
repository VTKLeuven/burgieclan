<?php

namespace App\Tests\Api;

use App\Factory\UserFactory;
use App\Service\VtkService\VtkBlokken;
use App\Service\VtkService\VtkServiceSignature;
use Psr\Log\NullLogger;
use Symfony\Component\HttpClient\Exception\TransportException;
use Symfony\Component\HttpClient\MockHttpClient;
use Symfony\Component\HttpClient\Response\MockResponse;
use Zenstruck\Browser\KernelBrowser;

/**
 * The /blokken page as "Samen blokken" on vtk.be (VtkBlokken). vtk.be is mocked; what it receives is checked
 * as vtk.be checks it (lib/burgieclan/member.ts there).
 */
class VtkBlokkenTest extends ApiTestCase
{
    private const SECRET = 'a-secret-only-these-tests-know-000000000';

    /** @var list<array{method: string, url: string, headers: array<string, string>, body: string}> */
    private array $vtkRequests = [];

    /** @var callable(string, string): MockResponse */
    private $vtk;

    private function browserWithVtk(): KernelBrowser
    {
        $browser = $this->browser();
        $browser->client()->disableReboot();
        $client = new MockHttpClient(
            function (string $method, string $url, array $options): MockResponse {
                $headers = [];
                foreach ($options['headers'] ?? [] as $line) {
                    [$name, $value] = explode(': ', $line, 2);
                    $headers[strtolower($name)] = $value;
                }
                $body = (string) ($options['body'] ?? '');
                $this->vtkRequests[] = ['method' => $method, 'url' => $url, 'headers' => $headers, 'body' => $body];

                return ($this->vtk)($method, $url);
            }
        );
        self::getContainer()->set(VtkBlokken::class, new VtkBlokken($client, new VtkServiceSignature(self::SECRET), new NullLogger(), 'http://vtk.test'));

        return $browser;
    }

    private function token(?string $fluxusSub = 'vtk-user-1'): string
    {
        $user = UserFactory::createOne(['email' => 'r0123456@student.kuleuven.be', 'fullName' => 'Ada', 'plainPassword' => 'password', 'fluxusSub' => $fluxusSub]);

        return $this->getToken($user->getUsername(), 'password');
    }

    /**
     * @param array<string, mixed>|null $json
     *
     * @return array<string, mixed>
     */
    private function call(KernelBrowser $browser, string $token, string $method, string $path, ?array $json = null, int $status = 200): array
    {
        $options = ['headers' => ['Authorization' => 'Bearer ' . $token]];
        if (null !== $json) {
            $options['json'] = $json;
        }
        $browser->request($method, '/api/vtk_blokken' . $path, $options)->assertStatus($status);

        return json_decode($browser->content(), true) ?? [];
    }

    public function testPassesARouteOnSignedWithItsQuery(): void
    {
        $token = $this->token();
        $browser = $this->browserWithVtk();
        $this->vtk = fn (): MockResponse => new MockResponse('{"period":"week","builds":[]}');

        $answer = $this->call($browser, $token, 'GET', '/stad?terug=1&periode=week&evil=1');
        $this->assertSame('week', $answer['period']);

        $request = $this->vtkRequests[0];
        $target = '/api/app/v1/studeren/stad?periode=week&terug=1';
        $this->assertSame('http://vtk.test' . $target, $request['url']);
        $this->assertSame(
            (new VtkServiceSignature(self::SECRET))->sign('GET', $target, (int) $request['headers']['x-vtk-timestamp'], $request['headers']['x-vtk-user'], ''),
            $request['headers']['x-vtk-signature']
        );
    }

    public function testPassesTheMomentOfAStop(): void
    {
        $token = $this->token();
        $browser = $this->browserWithVtk();
        $this->vtk = fn (): MockResponse => new MockResponse('{"finishedSeconds":0}');

        // "Forgot to stop your timer?": stopping at the moment you chose, at the building it was for.
        $this->call($browser, $token, 'DELETE', '/sessie?build=b1&at=2026-12-20T11:45:00.000Z');
        $this->assertSame(
            'http://vtk.test/api/app/v1/studeren/sessie?at=2026-12-20T11%3A45%3A00.000Z&build=b1',
            $this->vtkRequests[0]['url']
        );
    }

    public function testPassesTheBodyAndTheErrorCodesOfVtk(): void
    {
        $token = $this->token();
        $browser = $this->browserWithVtk();
        $this->vtk = fn (): MockResponse => new MockResponse('{"error":"NOT_ENOUGH_COINS"}', ['http_code' => 400]);

        $answer = $this->call($browser, $token, 'POST', '/winkel', ['buy' => 'avatar:raket'], 400);
        $this->assertSame('NOT_ENOUGH_COINS', $answer['error']);
        // The frontend's ApiClient keeps only `reason`, so the code is copied there.
        $this->assertSame('NOT_ENOUGH_COINS', $answer['reason']);
        $this->assertSame('POST', $this->vtkRequests[0]['method']);
        $this->assertSame('{"buy":"avatar:raket"}', $this->vtkRequests[0]['body']);
    }

    public function testPassesTheQuestionsOfAnExam(): void
    {
        $token = $this->token();
        $browser = $this->browserWithVtk();
        $this->vtk = fn (): MockResponse => new MockResponse('{}');

        $this->call($browser, $token, 'GET', '/examens/vragen/e1?vak=12&anders=1');
        $this->call($browser, $token, 'POST', '/examens/vragen/e1', ['questions' => ['Bewijs de stelling']]);
        $this->call($browser, $token, 'DELETE', '/examens/vragen/e1');
        $this->call($browser, $token, 'GET', '/examens/vragen/e1/meer', null, 404);
        $this->assertSame('http://vtk.test/api/app/v1/studeren/examens/vragen/e1?vak=12', $this->vtkRequests[0]['url']);
        $this->assertSame('{"questions":["Bewijs de stelling"]}', $this->vtkRequests[1]['body']);
        $this->assertCount(3, $this->vtkRequests);
    }

    public function testOnlyTheRoutesOfSamenBlokken(): void
    {
        $token = $this->token();
        $browser = $this->browserWithVtk();
        $this->vtk = fn (): MockResponse => new MockResponse('{}');

        $this->call($browser, $token, 'GET', '/../tickets', null, 404);
        $this->call($browser, $token, 'GET', '/groepen/g1/leden', null, 404);
        $this->call($browser, $token, 'GET', '/groepen/g1/leden/u2?periode=week');
        $this->call($browser, $token, 'DELETE', '/groepen/g1?lid=u2');
        // On a visit: the island of a group member, leaving something there, and taking it away again.
        $this->call($browser, $token, 'GET', '/groepen/g1/leden/u2/eiland');
        $this->call($browser, $token, 'POST', '/groepen/g1/leden/u2/bezoek', ['kind' => 'bloem', 'flower' => 3]);
        $this->call($browser, $token, 'DELETE', '/bezoek/n1');
        $this->call($browser, $token, 'GET', '/feest');
        // Clearing a ruin from your island.
        $this->call($browser, $token, 'DELETE', '/ruines/b1');
        $this->call($browser, $token, 'DELETE', '/ruines', null, 404);
        // A request for a break: who is coming, and saying you are coming or not after all.
        $this->call($browser, $token, 'GET', '/pauzes/p1');
        $this->call($browser, $token, 'POST', '/pauzes/p1/kom');
        $this->call($browser, $token, 'DELETE', '/pauzes/p1/kom');
        $this->call($browser, $token, 'GET', '/pauzes', null, 404);
        $this->call($browser, $token, 'GET', '/pauzes/p1/wie', null, 404);
        $this->call($browser, $token, 'GET', '/groepen/g1/leden/u2/huis', null, 404);
        $this->assertSame('http://vtk.test/api/app/v1/studeren/groepen/g1?lid=u2', $this->vtkRequests[1]['url']);
        $this->assertSame('http://vtk.test/api/app/v1/studeren/bezoek/n1', $this->vtkRequests[4]['url']);
        $this->assertSame('http://vtk.test/api/app/v1/studeren/ruines/b1', $this->vtkRequests[6]['url']);
        $this->assertSame('http://vtk.test/api/app/v1/studeren/pauzes/p1/kom', $this->vtkRequests[8]['url']);
        $this->assertSame('DELETE', $this->vtkRequests[9]['method']);
        // What the group built in a day, week, month or the running period.
        $this->call($browser, $token, 'GET', '/groepen/g1/eiland?periode=week&terug=1');
        $this->assertStringStartsWith('http://vtk.test/api/app/v1/studeren/groepen/g1/eiland?', $this->vtkRequests[10]['url']);
        // The exams of the group, wishing luck, and your own exams copied from the block planner.
        $this->call($browser, $token, 'GET', '/groepen/g1/examens');
        $this->call($browser, $token, 'POST', '/examens/succes', ['examId' => 'e1']);
        $this->call($browser, $token, 'PUT', '/examens/kopie', ['exams' => []]);
        $this->call($browser, $token, 'GET', '/examens/e1', null, 404);
        $this->assertSame('http://vtk.test/api/app/v1/studeren/groepen/g1/examens', $this->vtkRequests[11]['url']);
        $this->assertSame('http://vtk.test/api/app/v1/studeren/examens/kopie', $this->vtkRequests[13]['url']);
        // Blok Wrapped: your exam period as a story.
        $this->call($browser, $token, 'GET', '/wrapped/2026', null, 404);
        // Moving, replacing or demolishing a building on your island.
        $this->call($browser, $token, 'PATCH', '/gebouwen/b1', ['swapWith' => 'b2']);
        $this->call($browser, $token, 'DELETE', '/gebouwen/b1');
        $this->call($browser, $token, 'DELETE', '/gebouwen', null, 404);
        $this->assertSame('http://vtk.test/api/app/v1/studeren/gebouwen/b1', $this->vtkRequests[14]['url']);
        $this->assertSame('PATCH', $this->vtkRequests[14]['method']);
        // Everything you ever got on a visit, the wall of a group, and clearing rubble together.
        $this->call($browser, $token, 'GET', '/bezoek');
        $this->call($browser, $token, 'GET', '/groepen/g1/muur');
        $this->call($browser, $token, 'POST', '/groepen/g1/muur', ['pixels' => [['x' => 0, 'y' => -1, 'color' => 3]]]);
        $this->call($browser, $token, 'GET', '/groepen/g1/puin');
        $this->call($browser, $token, 'POST', '/groepen/g1/leden/u2/ruines/b1');
        $this->call($browser, $token, 'DELETE', '/ruines/b1?prijs=100');
        $this->call($browser, $token, 'POST', '/groepen/g1/leden/u2/ruines', null, 404);
        $this->assertSame('http://vtk.test/api/app/v1/studeren/bezoek', $this->vtkRequests[16]['url']);
        $this->assertSame('http://vtk.test/api/app/v1/studeren/groepen/g1/muur', $this->vtkRequests[18]['url']);
        $this->assertSame('http://vtk.test/api/app/v1/studeren/groepen/g1/leden/u2/ruines/b1', $this->vtkRequests[20]['url']);
        $this->assertSame('http://vtk.test/api/app/v1/studeren/ruines/b1?prijs=100', $this->vtkRequests[21]['url']);
        $this->call($browser, $token, 'GET', '/wrapped');
        $last = end($this->vtkRequests);
        $this->assertSame('http://vtk.test/api/app/v1/studeren/wrapped', $last['url']);
        // Only the twenty-three calls that may pass reached vtk.be.
        $this->assertCount(23, $this->vtkRequests);
    }

    public function testNotForAccountsWithoutTheVtkLogin(): void
    {
        $token = $this->token(null);
        $browser = $this->browserWithVtk();
        $this->vtk = fn (): MockResponse => new MockResponse('{}');

        $this->assertSame(['available' => false], $this->call($browser, $token, 'GET', '/available'));
        $this->assertSame('NOT_AVAILABLE', $this->call($browser, $token, 'GET', '', null, 409)['reason']);
        $this->assertSame([], $this->vtkRequests);
    }

    public function testVtkRefusingOrUnreachable(): void
    {
        $token = $this->token();
        $browser = $this->browserWithVtk();

        $this->assertSame(['available' => true], $this->call($browser, $token, 'GET', '/available'));

        $this->vtk = fn (): MockResponse => new MockResponse('{"error":"UNAUTHENTICATED"}', ['http_code' => 401]);
        $this->assertSame('NOT_AVAILABLE', $this->call($browser, $token, 'GET', '', null, 409)['error']);

        $this->vtk = fn (): MockResponse => throw new TransportException('down');
        $this->call($browser, $token, 'GET', '', null, 502);
    }
}
